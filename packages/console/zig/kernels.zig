//! CPU kernels for the Frontbase WASM engine.
//! Ports the encoded row-product strategy from llm.asm/shared/matmul.asm to
//! GGUF blocks and wasm SIMD. See THIRD-PARTY-LICENSES.txt.
const std = @import("std");
const Lanes = 16;
const Codes = @Vector(Lanes, u8);
const Shorts = @Vector(Lanes, i16);
const Floats = @Vector(Lanes, f32);

fn load(comptime T: type, ptr: [*]const u8) T {
    return @as(*align(1) const T, @ptrCast(ptr)).*;
}

fn half(ptr: [*]const u8) f32 {
    return @floatCast(load(f16, ptr));
}

pub fn rowBytes(kind: u32, cols: usize) ?usize {
    const block: usize, const bytes: usize = switch (kind) {
        0 => .{ 1, 4 },
        1 => .{ 1, 2 },
        8 => .{ 32, 34 },
        12 => .{ 256, 144 },
        13 => .{ 256, 176 },
        14 => .{ 256, 210 },
        else => return null,
    };
    if (cols == 0 or cols % block != 0) return null;
    return std.math.mul(usize, cols / block, bytes) catch null;
}

const Affine = struct { scale: f32, min: f32 };

inline fn kScale(scales: [*]const u8, group: usize) [2]u8 {
    if (group < 4) return .{ scales[group] & 63, scales[group + 4] & 63 };
    return .{
        (scales[group + 4] & 15) | ((scales[group - 4] >> 6) << 4),
        (scales[group + 4] >> 4) | ((scales[group] >> 6) << 4),
    };
}

inline fn factors(comptime kind: u32, block: [*]const u8, start: usize) Affine {
    if (kind == 8) return .{ .scale = half(block), .min = 0 };
    if (kind == 14) {
        const subgroup: i8 = @bitCast(block[192 + start / 16]);
        return .{ .scale = half(block + 208) * @as(f32, @floatFromInt(subgroup)), .min = 0 };
    }
    const s = kScale(block + 4, start / 32);
    return .{ .scale = half(block) * @as(f32, @floatFromInt(s[0])), .min = half(block + 2) * @as(f32, @floatFromInt(s[1])) };
}

/// Unpack the next 16 weights in original tensor order.
inline fn codes(comptime kind: u32, block: [*]const u8, start: usize) Shorts {
    if (kind == 8) return @intCast(load(@Vector(Lanes, i8), block + 2 + start));
    const nibble: Codes = @splat(15);
    if (kind == 14) {
        const half_block = start / 128;
        const quarter = (start % 128) / 32;
        const lane = start % 32;
        const encoded = load(Codes, block + half_block * 64 + (quarter % 2) * 32 + lane);
        const low = (encoded >> @splat(@as(u3, @intCast(4 * (quarter / 2))))) & nibble;
        const upper = load(Codes, block + 128 + half_block * 32 + lane);
        const high = ((upper >> @splat(@as(u3, @intCast(quarter * 2)))) & @as(Codes, @splat(3))) << @splat(4);
        return @as(Shorts, @intCast(low | high)) - @as(Shorts, @splat(32));
    }
    const group = start / 32;
    const low_offset: usize = if (kind == 13) 48 else 16;
    const encoded = load(Codes, block + low_offset + group / 2 * 32 + start % 32);
    const low = (encoded >> @splat(@as(u3, @intCast((group % 2) * 4)))) & nibble;
    if (kind == 12) return @intCast(low);
    const high = ((load(Codes, block + 16 + start % 32) >> @splat(@as(u3, @intCast(group)))) & @as(Codes, @splat(1))) << @splat(4);
    return @intCast(low | high);
}

fn transformRow(comptime kind: u32, comptime dot: bool, bytes: [*]const u8, cols: usize, input: []const f32, output: []f32) f32 {
    var sum: @Vector(4, f32) = @splat(0);
    if (kind == 0 or kind == 1) {
        for (0..cols) |i| {
            const v = if (kind == 0) load(f32, bytes + i * 4) else half(bytes + i * 2);
            if (dot) sum[i % 4] += v * input[i] else output[i] = v;
        }
    } else {
        const n = if (kind == 8) 32 else 256;
        const stride = comptime rowBytes(kind, n).?;
        var base: usize = 0;
        while (base < cols) : (base += n) {
            const block = bytes + base / n * stride;
            var start: usize = 0;
            while (start < n) : (start += Lanes) {
                const scale = factors(kind, block, start);
                const q: Floats = @floatFromInt(codes(kind, block, start));
                const v = q * @as(Floats, @splat(scale.scale)) - @as(Floats, @splat(scale.min));
                const i = base + start;
                if (dot) {
                    // Accumulate in hardware-sized lanes across groups. A horizontal
                    // reduction for every 4 weights is expensive on wasm32.
                    inline for (0..4) |j| {
                        const xs: @Vector(4, f32) = input[i + 4 * j ..][0..4].*;
                        const vs = @shuffle(f32, v, undefined, @Vector(4, i32){ 4 * j, 4 * j + 1, 4 * j + 2, 4 * j + 3 });
                        sum += xs * vs;
                    }
                } else output[i..][0..Lanes].* = v;
            }
        }
    }
    return @reduce(.Add, sum);
}

// One activation quantization feeds every output row. Groups of 32 share one scale. The sums supply Q4_K/Q5_K's offset correction.
const Activation = struct {
    values: [32]i16,
    sum: i32,
    scale: f32,
};
const max_columns = 3584;
const maximum_groups = max_columns / 32;
const Partials = @Vector(4, i32);
const HalfShorts = @Vector(8, i16);
extern fn @"llvm.wasm.dot"(a: HalfShorts, b: HalfShorts) Partials;

fn pack(input: []const f32, groups: []Activation) void {
    for (groups[0 .. input.len / 32], 0..) |*group, index| {
        const chunk = input[index * 32 ..][0..32];
        var magnitude: f32 = 0;
        for (chunk) |v| magnitude = @max(magnitude, @abs(v));
        const inverse = if (magnitude == 0) 0 else 32767 / magnitude;
        group.scale = magnitude / 32767;
        group.sum = 0;
        for (chunk, &group.values) |v, *q| {
            q.* = @intFromFloat(@round(v * inverse));
            group.sum += q.*;
        }
    }
}
inline fn pairDot(a: HalfShorts, b: HalfShorts) Partials {
    if (@import("builtin").cpu.arch == .wasm32) return @"llvm.wasm.dot"(a, b);
    const wide_a: @Vector(8, i32) = @intCast(a);
    const wide_b: @Vector(8, i32) = @intCast(b);
    const p = wide_a * wide_b;
    return @shuffle(i32, p, undefined, [4]i32{ 0, 2, 4, 6 }) + @shuffle(i32, p, undefined, [4]i32{ 1, 3, 5, 7 });
}

inline fn dot16(w: Shorts, x: *const [16]i16) Partials {
    const a: @Vector(16, i16) = x.*;
    const lo = [8]i32{ 0, 1, 2, 3, 4, 5, 6, 7 };
    const hi = [8]i32{ 8, 9, 10, 11, 12, 13, 14, 15 };
    return pairDot(@shuffle(i16, w, undefined, lo), @shuffle(i16, a, undefined, lo)) +
        pairDot(@shuffle(i16, w, undefined, hi), @shuffle(i16, a, undefined, hi));
}

fn packedRow(comptime kind: u32, bytes: [*]const u8, cols: usize, groups: [*]const Activation) f32 {
    const n = if (kind == 8) 32 else 256;
    const stride = comptime rowBytes(kind, n).?;
    var total: f32 = 0;
    var base: usize = 0;
    while (base < cols) : (base += n) {
        const block = bytes + base / n * stride;
        const activation = groups + base / 32;
        inline for (0..n / 32) |group| {
            var products: Partials = undefined;
            var minimum: i32 = 0;
            const g = &activation[group];
            const lo = dot16(codes(kind, block, 32 * group), g.values[0..16]);
            const hi = dot16(codes(kind, block, 32 * group + 16), g.values[16..32]);
            if (kind == 8) {
                products = lo + hi;
            } else if (kind == 14) {
                const s0: i8 = @bitCast(block[192 + group * 2]);
                const s1: i8 = @bitCast(block[193 + group * 2]);
                products = lo * @as(Partials, @splat(s0)) + hi * @as(Partials, @splat(s1));
            } else {
                const s = kScale(block + 4, group);
                products = (lo + hi) * @as(Partials, @splat(s[0]));
                minimum = @as(i32, s[1]) * g.sum;
            }
            const d = if (kind == 14) half(block + 208) else half(block);
            const product = d * @reduce(.Add, @as(@Vector(4, f32), @floatFromInt(products)));
            const bias = if (kind == 12 or kind == 13) half(block + 2) * @as(f32, @floatFromInt(minimum)) else 0;
            total += g.scale * (product - bias);
        }
    }
    return total;
}

// Split each activation into a signed coarse byte and a signed residual byte.
// The radix 254 leaves room for both endpoints of a rounded half interval.
// The reconstructed activation is scale * (254 * coarse + residual).
// One packed group feeds all rows. K weight codes stay in the 0..127 range.
const ByteGroup = struct {
    values: [32]i8,
    residual: [32]i8,
    sum: i32,
    lower_sum: i32,
    residual_sum: i32,
    residual_lower_sum: i32,
    scale: f32,
};
const byte_radix = 254;
const ByteVector = @Vector(16, i8);
extern fn @"llvm.wasm.relaxed.dot.i8x16.i7x16.add.signed"(ByteVector, ByteVector, Partials) Partials;

// Keep the signed-16 fallback available in ordinary SIMD128 modules.
fn byteTarget() bool {
    return builtin.cpu.arch == .wasm32 and std.Target.wasm.featureSetHas(builtin.cpu.features, .relaxed_simd);
}
fn usesByteDot(tensor: Tensor) bool {
    if (comptime !byteTarget()) return false;
    return tensor.kind == 12 or tensor.kind == 13 or tensor.kind == 14;
}

fn packBytes(input: []const f32, groups: []ByteGroup) void {
    for (groups[0..input.len / 32], 0..) |*group, index| {
        const chunk = input[index * 32 ..][0..32];
        var magnitude: f32 = 0;
        for (chunk) |v| magnitude = @max(magnitude, @abs(v));
        const inverse = if (magnitude == 0) 0 else 127 / magnitude;
        group.scale = magnitude / (127 * byte_radix);
        group.sum = 0;
        group.lower_sum = 0;
        group.residual_sum = 0;
        group.residual_lower_sum = 0;
        for (chunk, &group.values, 0..) |v, *dst, i| {
            const value = v * inverse;
            const coarse = @round(value);
            dst.* = @intFromFloat(coarse);
            const fine: i8 = @intFromFloat(@round((value - coarse) * byte_radix));
            group.residual[i] = fine;
            group.residual_sum += fine;
            if (i < 16) group.residual_lower_sum += fine;
            group.sum += dst.*;
            if (i < 16) group.lower_sum += dst.*;
        }
    }
}

inline fn byteDot(activation: ByteVector, weight: ByteVector, prior: Partials) Partials {
    if (comptime byteTarget()) {
        return @"llvm.wasm.relaxed.dot.i8x16.i7x16.add.signed"(activation, weight, prior);
    }
    const even = [8]i32{ 0, 2, 4, 6, 8, 10, 12, 14 };
    const odd = [8]i32{ 1, 3, 5, 7, 9, 11, 13, 15 };
    return prior + pairDot(@intCast(@shuffle(i8, activation, undefined, even)), @intCast(@shuffle(i8, weight, undefined, even))) +
        pairDot(@intCast(@shuffle(i8, activation, undefined, odd)), @intCast(@shuffle(i8, weight, undefined, odd)));
}

inline fn byteGroupDot(comptime kind: u32, values: *const [32]i8, low_codes: ByteVector, high_codes: ByteVector, s0: i32, s1: i32, sum: i32, lower_sum: i32) i32 {
    const lo = byteDot(values[0..16].*, low_codes, @splat(0));
    const products = if (kind == 14)
        lo * @as(Partials, @splat(s0)) + byteDot(values[16..32].*, high_codes, @splat(0)) * @as(Partials, @splat(s1))
    else
        byteDot(values[16..32].*, high_codes, lo) * @as(Partials, @splat(s0));
    const center = if (kind == 14) 32 * (s0 * lower_sum + s1 * (sum - lower_sum)) else 0;
    return @reduce(.Add, products) - center;
}

fn byteTile(comptime kind: u32, comptime count: usize, job: *const RowsJob, row: [*]const u8, row_index: usize, first: usize) void {
    const block_bytes = comptime rowBytes(kind, 256).?;
    const groups = &job.activations.bytes;
    var totals = [_]f32{0} ** count;
    var base: usize = 0;
    while (base < job.tensor.cols) : (base += 256) {
        const block = row + base / 256 * block_bytes;
        const d = half(if (kind == 14) block + 208 else block);
        const d_min = if (kind == 14) 0 else half(block + 2);
        inline for (0..8) |g| {
            // Relaxed dot treats negative bytes in its second operand differently
            // across hosts. Offset signed Q6_K weights to 0..63 and subtract the
            // activation sum separately for each independently scaled half.
            const offset: Shorts = @splat(if (kind == 14) 32 else 0);
            const low_codes: ByteVector = @intCast(codes(kind, block, g * 32) + offset);
            const high_codes: ByteVector = @intCast(codes(kind, block, g * 32 + 16) + offset);
            const factor = if (kind == 14) [2]u8{0, 0} else kScale(block + 4, g);
            const s0: i32 = if (kind == 14) @as(i8, @bitCast(block[192 + g * 2])) else factor[0];
            const s1: i32 = if (kind == 14) @as(i8, @bitCast(block[193 + g * 2])) else factor[0];
            inline for (0..count) |t| {
                const x = &groups[first + t][base / 32 + g];
                const coarse = byteGroupDot(kind, &x.values, low_codes, high_codes, s0, s1, x.sum, x.lower_sum);
                const fine = byteGroupDot(kind, &x.residual, low_codes, high_codes, s0, s1, x.residual_sum, x.residual_lower_sum);
                const dot = @as(f32, @floatFromInt(coarse)) * byte_radix + @as(f32, @floatFromInt(fine));
                const bias = d_min * @as(f32, @floatFromInt(@as(i32, factor[1]) * (x.sum * byte_radix + x.residual_sum)));
                totals[t] += x.scale * (d * dot - bias);
            }
        }
    }
    inline for (0..count) |t| job.output[(first + t) * job.tensor.rows + row_index] = totals[t];
}

// One scale per 256 activation values. Each 32-value group has one integer
// multiplier and 32 signed bytes. The signed sums include the multiplier,
// and supply the affine or Q6_K zero-point correction without rereading inputs.
const ScaledGroup = struct {
    values: [32]i8,
    multiplier: i32,
    lower_sum: i32,
    upper_sum: i32,
};
const ScaledBlock = struct {
    groups: [8]ScaledGroup,
    scale: f32,
};

pub var fast_mode_256 = false;

fn packScaledBlocks(input: []const f32, blocks: []ScaledBlock) void {
    for (blocks[0 .. input.len / 256], 0..) |*block, b| {
        const values = input[b * 256 ..][0..256];
        var maxima: [8]f32 = undefined;
        var maximum: f32 = 0;
        for (&maxima, 0..) |*m, g| {
            var local: f32 = 0;
            for (values[g * 32 ..][0..32]) |v| local = @max(local, @abs(v));
            m.* = local;
            maximum = @max(maximum, local);
        }
        block.scale = maximum / (15 * 127);
        if (block.scale == 0) {
            @memset(std.mem.asBytes(&block.groups), 0);
            continue;
        }
        for (&block.groups, maxima, 0..) |*group, local, g| {
            if (local == 0) {
                group.* = std.mem.zeroes(ScaledGroup);
                continue;
            }
            group.multiplier = @intFromFloat(@max(1, @min(15, @ceil((local / maximum) * 15))));
            const group_scale = block.scale * @as(f32, @floatFromInt(group.multiplier));
            const inverse = 1 / group_scale;
            var sums = [2]i32{ 0, 0 };
            for (&group.values, values[g * 32 ..][0..32], 0..) |*out, v, i| {
                const normalized = if (std.math.isFinite(inverse)) v * inverse else v / group_scale;
                out.* = @intFromFloat(@max(-127, @min(127, @round(normalized))));
                sums[i / 16] += out.*;
            }
            group.lower_sum = sums[0] * group.multiplier;
            group.upper_sum = sums[1] * group.multiplier;
        }
    }
}

// Q5_K's raw product is bounded by 256*31*63*15*127 < 2^31. Q6_K
// uses unsigned codes for portable relaxed-dot semantics; its raw sum can
// exceed i32. Reduce each 128-value half and subtract its zero point first.
// The final centered Q6_K sum is bounded by 256*32*128*15*127 < 2^31.
fn scaledTile(comptime kind: u32, comptime count: usize, job: *const RowsJob, row: [*]const u8, row_index: usize, first: usize) void {
    const stride = comptime rowBytes(kind, 256).?;
    const subdivisions = if (kind == 14) 2 else 1;
    const groups_per_part = 8 / subdivisions;
    var totals = [_]f32{0} ** count;
    for (0 .. job.tensor.cols / 256) |b| {
        const block = row + b * stride;
        const d = half(if (kind == 14) block + 208 else block);
        const d_min = if (kind == 14) 0 else half(block + 2);
        var dot = [_]i32{0} ** count;
        var bias = [_]i32{0} ** count;
        inline for (0..subdivisions) |part| {
            var partials = [_]Partials{@splat(0)} ** count;
            var correction = [_]i32{0} ** count;
            inline for (0..groups_per_part) |within| {
                const g = part * groups_per_part + within;
                const offset: Shorts = @splat(if (kind == 14) 32 else 0);
                const low_codes: ByteVector = @intCast(codes(kind, block, g * 32) + offset);
                const high_codes: ByteVector = @intCast(codes(kind, block, g * 32 + 16) + offset);
                const factor = if (kind == 14) [2]u8{0, 0} else kScale(block + 4, g);
                const s0: i32 = if (kind == 14) @as(i8, @bitCast(block[192 + 2 * g])) else factor[0];
                const s1: i32 = if (kind == 14) @as(i8, @bitCast(block[193 + 2 * g])) else s0;
                inline for (0..count) |t| {
                    const x = &job.activations.scaled[first + t][b].groups[g];
                    const lo = byteDot(x.values[0..16].*, low_codes, @splat(0));
                    const lower_scale: Partials = @splat(s0 * x.multiplier);
                    if (kind == 14) {
                        const hi = byteDot(x.values[16..32].*, high_codes, @splat(0));
                        partials[t] += lower_scale * lo + @as(Partials, @splat(s1 * x.multiplier)) * hi;
                        correction[t] += 32 * (s0 * x.lower_sum + s1 * x.upper_sum);
                    } else {
                        partials[t] += lower_scale * byteDot(x.values[16..32].*, high_codes, lo);
                        bias[t] += @as(i32, factor[1]) * (x.lower_sum + x.upper_sum);
                    }
                }
            }
            inline for (0..count) |t| dot[t] += @reduce(.Add, partials[t]) - correction[t];
        }
        inline for (0..count) |t| {
            totals[t] += job.activations.scaled[first + t][b].scale * (d * @as(f32, @floatFromInt(dot[t])) - d_min * @as(f32, @floatFromInt(bias[t])));
        }
    }
    inline for (0..count) |t| job.output[(first + t) * job.tensor.rows + row_index] = totals[t];
}

fn computeBytes(comptime kind: u32, comptime tile: anytype, job: *const RowsJob, start: usize, end: usize) void {
    const stride = rowBytes(kind, job.tensor.cols).?;
    for (start..end) |row_index| {
        const row = job.tensor.data + row_index * stride;
        var t: usize = 0;
        while (t + 4 <= job.batch) : (t += 4) tile(kind, 4, job, row, row_index, t);
        while (t < job.batch) : (t += 1) tile(kind, 1, job, row, row_index, t);
    }
}

pub const Tensor = struct {
    data: [*]const u8,
    kind: u32,
    cols: usize,
    rows: usize,

    pub fn matvec(self: Tensor, input: []const f32, output: []f32) void {
        self.matBatch(input, output, 1);
    }

    pub fn matBatch(self: Tensor, input: []const f32, output: []f32, count: usize) void {
        std.debug.assert(count > 0 and count <= max_batch and self.cols <= max_columns);
        std.debug.assert(input.len == self.cols * count and output.len == self.rows * count);
        const scaled = fast_mode_256 and (self.kind == 12 or self.kind == 13 or self.kind == 14);
        if (scaled) {
            packed_inputs = .{ .scaled = undefined };
            for (0..count) |t| packScaledBlocks(input[t * self.cols ..][0..self.cols], &packed_inputs.scaled[t]);
        } else if (usesByteDot(self)) {
            packed_inputs = .{ .bytes = undefined };
            for (0..count) |t| packBytes(input[t * self.cols ..][0..self.cols], &packed_inputs.bytes[t]);
        } else if (self.kind != 0 and self.kind != 1) {
            packed_inputs = .{ .wide = undefined };
            for (0..count) |t| pack(input[t * self.cols ..][0..self.cols], &packed_inputs.wide[t]);
        }
        const job = RowsJob{ .tensor = self, .input = input.ptr, .output = output.ptr, .activations = &packed_inputs, .batch = count, .scaled = scaled };
        if (comptime sharedTarget()) {
            if (self.rows >= 256) {
                parallelRows(&job, self.rows);
                return;
            }
        }
        compute(&job, 0, self.rows);
    }

    pub fn row(self: Tensor, index: usize, output: []f32) void {
        std.debug.assert(output.len == self.cols and index < self.rows);
        switch (self.kind) {
            inline 0, 1, 8, 12, 13, 14 => |kind| {
                const stride = rowBytes(kind, self.cols).?;
                _ = transformRow(kind, false, self.data + index * stride, self.cols, &.{}, output);
            },
            else => unreachable,
        }
    }
};

const builtin = @import("builtin");
pub fn sharedTarget() bool {
    return builtin.cpu.arch == .wasm32 and std.Target.wasm.featureSetHas(builtin.cpu.features, .atomics);
}
extern "env" fn parallelRows(job: *const RowsJob, rows: usize) void;
pub const max_batch = 32;
const PackedInputs = union {
    scaled: [max_batch][max_columns / 256]ScaledBlock,
    wide: [max_batch][maximum_groups]Activation,
    // The ordinary SIMD128 binary uses only the existing 16-bit workspace.
    bytes: [max_batch][if (byteTarget() or builtin.is_test) maximum_groups else 0]ByteGroup,
};
var packed_inputs: PackedInputs = undefined;

// All pointers refer to coordinator memory. Every lane writes disjoint result
// rows for every token. The model's recurrent and KV updates remain ordered.
pub const RowsJob = struct {
    tensor: Tensor,
    input: [*]const f32,
    output: [*]f32,
    activations: *const PackedInputs,
    batch: usize,
    scaled: bool = false,
};

// Keep several prompt-token products live while the same Q4_K weight group is
// unpacked. Each token accumulates its groups in the same order as packedRow.
fn packedQ4Tile(comptime count: usize, job: *const RowsJob, row: [*]const u8, row_index: usize, first: usize) void {
    var totals = [_]f32{0} ** count;
    for (0..job.tensor.cols / 256) |b| {
        const block = row + b * 144;
        const d = half(block);
        const dmin = half(block + 2);
        inline for (0..8) |group| {
            const weights_lo = codes(12, block, group * 32);
            const weights_hi = codes(12, block, group * 32 + 16);
            const scale = kScale(block + 4, group);
            inline for (0..count) |t| {
                const g = &job.activations.wide[first + t][b * 8 + group];
                const dots = dot16(weights_lo, g.values[0..16]) + dot16(weights_hi, g.values[16..32]);
                const products = dots * @as(Partials, @splat(scale[0]));
                const product = d * @reduce(.Add, @as(@Vector(4, f32), @floatFromInt(products)));
                const bias = dmin * @as(f32, @floatFromInt(@as(i32, scale[1]) * g.sum));
                totals[t] += g.scale * (product - bias);
            }
        }
    }
    inline for (0..count) |t| job.output[(first + t) * job.tensor.rows + row_index] = totals[t];
}

// Transpose four tokens' partials into one vector per reduction lane. This
// preserves the left-to-right f32 sum of packedRow for each individual token.
const FourFloats = @Vector(4, f32);
inline fn sumFourProducts(p: [4]FourFloats) FourFloats {
    const ab_lo = @shuffle(f32, p[0], p[1], [4]i32{ 0, -1, 1, -2 });
    const cd_lo = @shuffle(f32, p[2], p[3], [4]i32{ 0, -1, 1, -2 });
    const ab_hi = @shuffle(f32, p[0], p[1], [4]i32{ 2, -3, 3, -4 });
    const cd_hi = @shuffle(f32, p[2], p[3], [4]i32{ 2, -3, 3, -4 });
    const low = [4]i32{ 0, 1, -1, -2 };
    const high = [4]i32{ 2, 3, -3, -4 };
    return @shuffle(f32, ab_lo, cd_lo, low) + @shuffle(f32, ab_lo, cd_lo, high) +
        @shuffle(f32, ab_hi, cd_hi, low) + @shuffle(f32, ab_hi, cd_hi, high);
}

fn packedQ4Four(job: *const RowsJob, row: [*]const u8, row_index: usize, first: usize) void {
    var totals: FourFloats = @splat(0);
    for (0..job.tensor.cols / 256) |b| {
        const block = row + b * 144;
        const d: FourFloats = @splat(half(block));
        const dmin: FourFloats = @splat(half(block + 2));
        for (0..4) |pair| {
            inline for (0..2) |subgroup| {
                const group = pair * 2 + subgroup;
                const weights_lo = codes(12, block, group * 32);
                const weights_hi = codes(12, block, group * 32 + 16);
                const scale = kScale(block + 4, group);
                var sums: Partials = undefined;
                var scales: FourFloats = undefined;
                var products: [4]FourFloats = undefined;
                inline for (0..4) |t| {
                    const g = &job.activations.wide[first + t][b * 8 + group];
                    const dots = dot16(weights_lo, g.values[0..16]) + dot16(weights_hi, g.values[16..32]);
                    products[t] = @floatFromInt(dots * @as(Partials, @splat(scale[0])));
                    scales[t] = g.scale;
                    sums[t] = g.sum;
                }
                const product = d * sumFourProducts(products);
                const bias = dmin * @as(FourFloats, @floatFromInt(sums * @as(Partials, @splat(scale[1]))));
                totals += scales * (product - bias);
            }
        }
    }
    inline for (0..4) |t| job.output[(first + t) * job.tensor.rows + row_index] = totals[t];
}

fn packedQ4Batch(job: *const RowsJob, start: usize, end: usize) void {
    const m = job.tensor;
    const stride = rowBytes(12, m.cols).?;
    for (start..end) |row_index| {
        const row = m.data + row_index * stride;
        var first: usize = 0;
        while (first + 4 <= job.batch) : (first += 4) packedQ4Four(job, row, row_index, first);
        if (first + 2 <= job.batch) {
            packedQ4Tile(2, job, row, row_index, first);
            first += 2;
        }
        if (first < job.batch) job.output[first * m.rows + row_index] = packedRow(12, row, m.cols, &job.activations.wide[first]);
    }
}

pub fn compute(job: *const RowsJob, start: usize, end: usize) void {
    const m = job.tensor;
    if (job.scaled) {
        switch (m.kind) {
            inline 12, 13, 14 => |kind| return computeBytes(kind, scaledTile, job, start, end),
            else => unreachable,
        }
    }
    if (comptime byteTarget()) {
        switch (m.kind) {
            inline 12, 13, 14 => |kind| return computeBytes(kind, byteTile, job, start, end),
            else => {},
        }
    }
    if (m.kind == 12 and job.batch > 1) return packedQ4Batch(job, start, end);
    switch (m.kind) {
        inline 0, 1, 8, 12, 13, 14 => |kind| {
            const stride = rowBytes(kind, m.cols).?;
            for (start..end) |row_index| {
                const row = m.data + row_index * stride;
                for (0..job.batch) |t| {
                    job.output[t * m.rows + row_index] = if (kind == 0 or kind == 1)
                        transformRow(kind, true, row, m.cols, job.input[t * m.cols ..][0..m.cols], &.{})
                    else
                        packedRow(kind, row, m.cols, &job.activations.wide[t]);
                }
            }
        },
        else => unreachable,
    }
}

pub fn rmsNorm(input: []const f32, weight: []const f32, output: []f32, eps: f32) void {
    std.debug.assert(input.len == output.len and input.len == weight.len and input.len > 0);
    var squares: f32 = 0;
    for (input) |v| squares += v * v;
    const inverse = 1 / @sqrt(squares / @as(f32, @floatFromInt(input.len)) + eps);
    for (input, weight, output) |x, w, *y| y.* = (x * inverse) * w;
}

test "GGUF K layout includes minimums and signed 6-bit codes" {
    var q4 = [_]u8{0} ** 144;
    q4[1] = 0x3c; // fp16 1
    q4[3] = 0x40; // fp16 2
    @memset(q4[4..12], 1);
    @memset(q4[12..16], 0x11);
    @memset(q4[16..], 0x43);
    var values: [256]f32 = undefined;
    var sum: [1]f32 = undefined;
    const ones = [_]f32{1} ** 256;
    const tensor = Tensor{ .data = &q4, .kind = 12, .cols = 256, .rows = 1 };
    tensor.row(0, &values);
    for (values, 0..) |value, i| try std.testing.expectEqual(@as(f32, if (i / 32 % 2 == 0) 1 else 2), value);
    tensor.matvec(&ones, &sum);
    try std.testing.expectEqual(@as(f32, 384), sum[0]);

    var q6 = [_]u8{0} ** 210;
    q6[209] = 0x3c;
    @memset(q6[192..208], 1);
    @memset(q6[128..192], 0xe4);
    const six = Tensor{ .data = &q6, .kind = 14, .cols = 256, .rows = 1 };
    six.row(0, &values);
    for (values, 0..) |value, i| try std.testing.expectEqual(@as(f32, @floatFromInt(@as(i32, @intCast(i / 32 % 4)) * 16 - 32)), value);
}

test "Q8_0 sign and Q5_K high bits survive expansion" {
    var q8 = [_]u8{0} ** 34;
    q8[1] = 0x38; // fp16 0.5
    @memset(q8[2..18], 0x80);
    @memset(q8[18..], 0x7f);
    var eight_values: [32]f32 = undefined;
    var sum: [1]f32 = undefined;
    const eight = Tensor{ .data = &q8, .kind = 8, .cols = 32, .rows = 1 };
    eight.row(0, &eight_values);
    try std.testing.expectEqual(@as(f32, -64), eight_values[0]);
    try std.testing.expectEqual(@as(f32, 63.5), eight_values[31]);
    eight.matvec(&([_]f32{1} ** 32), &sum);
    try std.testing.expectApproxEqAbs(@as(f32, -8), sum[0], 0.01);

    var q5 = [_]u8{0} ** 176;
    q5[1] = 0x3c;
    @memset(q5[4..8], 1);
    @memset(q5[12..16], 1);
    @memset(q5[16..48], 0b10000101);
    @memset(q5[48..], 0x33);
    const five = Tensor{ .data = &q5, .kind = 13, .cols = 256, .rows = 1 };
    var five_values: [256]f32 = undefined;
    five.row(0, &five_values);
    for (five_values, 0..) |value, i| {
        const group = i / 32;
        const has_high_bit = group == 0 or group == 2 or group == 7;
        try std.testing.expectEqual(@as(f32, if (has_high_bit) 19 else 3), value);
    }
}

test "packed row shapes must align and fit address space" {
    try std.testing.expectEqual(@as(?usize, null), rowBytes(12, 255));
    try std.testing.expectEqual(@as(?usize, null), rowBytes(0, std.math.maxInt(usize)));
    try std.testing.expectEqual(@as(?usize, 210), rowBytes(14, 256));
}

test "packed dot matches an independent dense dot on mixed-sign activations" {
    var random = std.Random.DefaultPrng.init(72347);
    var data: [420]u8 = undefined;
    var input: [512]f32 = undefined;
    var decoded: [512]f32 = undefined;
    for (&input) |*v| v.* = random.random().float(f32) * 2 - 1;
    inline for (.{ 8, 12, 13, 14 }) |kind| {
        const cols = if (kind == 8) 64 else 512;
        random.random().bytes(&data);
        const stride = comptime rowBytes(kind, cols / 2).?;
        inline for (0..2) |block| {
            const offset = block * stride + if (kind == 14) @as(usize, 208) else 0;
            data[offset] = 0;
            data[offset + 1] = 0x32;
            if (kind == 12 or kind == 13) {
                data[offset + 2] = 0;
                data[offset + 3] = 0x35;
            }
        }
        const tensor = Tensor{ .data = &data, .kind = kind, .rows = 1, .cols = cols };
        tensor.row(0, decoded[0..cols]);
        var expected: f32 = 0;
        var magnitude: f32 = 0;
        for (input[0..cols], decoded[0..cols]) |x, w| {
            expected += x * w;
            magnitude += @abs(w);
        }
        var actual: [1]f32 = undefined;
        tensor.matvec(input[0..cols], &actual);
        try std.testing.expectApproxEqAbs(expected, actual[0], magnitude * 0.000022);
    }
}

test "activation scales include a negative maximum and preserve the sign" {
    var input = [_]f32{1} ** 64;
    input[0] = -17.25;
    input[42] = 13;
    var groups: [2]Activation = undefined;
    pack(&input, &groups);
    for (input, 0..) |v, i| {
        const g = groups[i / 32];
        try std.testing.expectApproxEqAbs(v, g.scale * @as(f32, @floatFromInt(g.values[i % 32])), g.scale);
    }
}

test "Q4_K prefill matches single-token products for every batch size" {
    const cols = 512;
    const rows = 3;
    var random = std.Random.DefaultPrng.init(1701024);
    var weights: [rows * 2 * 144]u8 = undefined;
    random.random().bytes(&weights);
    for (0..rows * 2) |block| {
        weights[block * 144 + 0 ..][0..4].* = .{ 0, 0x32, 0, 0x35 };
    }
    const tensor = Tensor{ .data = &weights, .kind = 12, .cols = cols, .rows = rows };
    var input: [max_batch * cols]f32 = undefined;
    for (&input) |*x| x.* = random.random().float(f32) * 8 - 4;
    @memset(input[0..32], 0);
    var expected: [max_batch * rows]f32 = undefined;
    for (0..max_batch) |t| tensor.matvec(input[t * cols ..][0..cols], expected[t * rows ..][0..rows]);
    var actual: [max_batch * rows]f32 = undefined;
    for (2..max_batch + 1) |count| {
        tensor.matBatch(input[0 .. count * cols], actual[0 .. count * rows], count);
        try std.testing.expectEqualSlices(u8, std.mem.sliceAsBytes(expected[0 .. count * rows]), std.mem.sliceAsBytes(actual[0 .. count * rows]));
    }
}

test "signed-byte tiled K rows match dense decoded weights and handle a one-token tail" {
    const count = 5;
    const cols = 512;
    const rows = 2;
    var rng = std.Random.DefaultPrng.init(5041);
    var input: [count * cols]f32 = undefined;
    for (&input) |*value| value.* = rng.random().float(f32) * 4 - 2;
    var scratch: PackedInputs = .{ .bytes = undefined };
    const quantized = &scratch.bytes;
    for (0..count) |t| packBytes(input[t * cols ..][0..cols], &quantized[t]);

    var weights: [840]u8 = undefined;
    var decoded: [cols]f32 = undefined;
    var result: [count * rows]f32 = undefined;
    inline for (.{ 12, 13, 14 }) |kind| {
        rng.random().bytes(&weights);
        const stride = comptime rowBytes(kind, 256).?;
        for (0..4) |i| {
            const block = weights[i * stride ..][0..stride];
            const at: usize = if (kind == 14) 208 else 0;
            block[at] = 0;
            block[at + 1] = 0x30;
            if (kind != 14) {
                block[2] = 0;
                block[3] = 0x34;
            }
        }
        const tensor = Tensor{ .data = &weights, .kind = kind, .cols = cols, .rows = rows };
        const job = RowsJob{ .tensor = tensor, .input = &input, .output = &result, .activations = &scratch, .batch = count };
        computeBytes(kind, byteTile, &job, 0, rows);
        for (0..rows) |r| {
            tensor.row(r, &decoded);
            for (0..count) |t| {
                var reference: f64 = 0;
                var absolute_sum: f64 = 0;
                for (decoded, 0..) |weight, i| {
                    const group = &quantized[t][i / 32];
                    const term = @as(f64, weight) * group.scale * @as(f64, @floatFromInt(@as(i32, group.values[i % 32]) * byte_radix + group.residual[i % 32]));
                    reference += term;
                    absolute_sum += @abs(term);
                }
                try std.testing.expectApproxEqAbs(reference, @as(f64, result[t * rows + r]), absolute_sum * 0.000001);
            }
        }
    }
}

test "signed-byte dot preserves signed activations and four-lane sums" {
    const x = ByteVector{ -127, 0, 127, -21, 35, 80, -57, -2, 93, -100, 4, -1, 31, 44, -56, 73 };
    const w = ByteVector{ 0, 63, 61, 2, 47, 38, 22, 23, 33, 30, 32, 28, 59, 9, 62, 1 };
    var reference = Partials{ 90, 40, -30, 77 };
    for (0..16) |i| reference[i / 4] += @as(i32, x[i]) * w[i];
    try std.testing.expectEqual(reference, byteDot(x, w, .{ 90, 40, -30, 77 }));
}

test "signed-byte packing retains minimums and zero groups" {
    var input = [_]f32{0} ** 64;
    input[32] = -17.5;
    input[44] = 10.0;
    var groups: [2]ByteGroup = undefined;
    packBytes(&input, &groups);
    try std.testing.expectEqual(@as(f32, 0), groups[0].scale);
    try std.testing.expectEqual(@as(i32, 0), groups[0].sum);
    try std.testing.expectEqual(@as(i8, -127), groups[1].values[0]);
    for (input[32..], groups[1].values, groups[1].residual) |v, hi, lo| try std.testing.expectApproxEqAbs(v, groups[1].scale * @as(f32, @floatFromInt(@as(i32, hi) * byte_radix + lo)), groups[1].scale);
}
test "signed-byte block scaling packs independent groups, zero blocks and extremes" {
    var input = [_]f32{0} ** 512;
    input[0] = -1905;
    input[1] = 1905;
    input[32] = 128;
    input[33] = -3;
    input[64] = 1;
    var quantized: [2]ScaledBlock = undefined;
    packScaledBlocks(&input, &quantized);
    const block = quantized[0];
    try std.testing.expectEqual(@as(f32, 1), block.scale);
    try std.testing.expectEqual(@as(i32, 15), block.groups[0].multiplier);
    try std.testing.expectEqual(@as(i8, -127), block.groups[0].values[0]);
    try std.testing.expectEqual(@as(i8, 127), block.groups[0].values[1]);
    try std.testing.expectEqual(@as(i32, 2), block.groups[1].multiplier);
    try std.testing.expectEqual(@as(i8, 64), block.groups[1].values[0]);
    try std.testing.expectEqual(@as(i32, 1), block.groups[2].multiplier);
    try std.testing.expectEqual(@as(i32, 0), block.groups[7].multiplier);
    try std.testing.expectEqual(@as(f32, 0), quantized[1].scale);
    for (quantized, 0..) |q, b| {
        for (q.groups, 0..) |group, g| {
            var sums: [2]i32 = .{ 0, 0 };
            for (group.values, 0..) |value, i| {
                sums[i / 16] += value;
                const step_size = q.scale * @as(f32, @floatFromInt(group.multiplier));
                const reconstructed = step_size * @as(f32, @floatFromInt(value));
                try std.testing.expect(@abs(input[b * 256 + g * 32 + i] - reconstructed) <= step_size * 0.5);
            }
            try std.testing.expectEqual(sums[0] * group.multiplier, group.lower_sum);
            try std.testing.expectEqual(sums[1] * group.multiplier, group.upper_sum);
        }
    }
}

test "signed-byte block scaling matches dense decoded rows in batch and single mode" {
    const count = 5;
    const cols = 512;
    const rows = 2;
    var rng = std.Random.DefaultPrng.init(71832);
    var input: [count * cols]f32 = undefined;
    for (&input) |*x| x.* = 6 * rng.random().float(f32) - 3;
    @memset(input[0..32], 0);
    var quantized: [count][2]ScaledBlock = undefined;
    for (0..count) |t| packScaledBlocks(input[t * cols ..][0..cols], &quantized[t]);

    const previous = fast_mode_256;
    fast_mode_256 = true;
    defer fast_mode_256 = previous;
    var weights: [840]u8 = undefined;
    var dense: [cols]f32 = undefined;
    var result: [count * rows]f32 = undefined;
    inline for (.{ 12, 13, 14 }) |kind| {
        rng.random().bytes(&weights);
        const stride = comptime rowBytes(kind, 256).?;
        for (0..4) |b| {
            const at = b * stride + @as(usize, if (kind == 14) 208 else 0);
            weights[at..][0..2].* = .{ 0, 0x32 };
            if (kind != 14) weights[at + 2 ..][0..2].* = .{ 0, 0x35 };
        }
        const tensor = Tensor{ .data = &weights, .kind = kind, .rows = rows, .cols = cols };
        tensor.matBatch(&input, &result, count);
        for (0..rows) |r| {
            tensor.row(r, &dense);
            for (0..count) |t| {
                var reference: f64 = 0;
                var norm: f64 = 0;
                for (dense, 0..) |w, i| {
                    const block = &quantized[t][i / 256];
                    const group = &block.groups[i / 32 % 8];
                    const x: f64 = @floatFromInt(group.multiplier * group.values[i % 32]);
                    const product = x * block.scale * @as(f64, w);
                    reference += product;
                    norm += @abs(product);
                }
                try std.testing.expectApproxEqAbs(reference, @as(f64, result[t * rows + r]), 0.000001 * norm);
            }
        }
        for (0..count) |t| {
            var single: [rows]f32 = undefined;
            tensor.matvec(input[t * cols ..][0..cols], &single);
            try std.testing.expectEqualSlices(f32, &single, result[t * rows ..][0..rows]);
        }
    }
}

test "signed-byte block Q6_K handles the largest signed scale and zero-point correction" {
    const previous = fast_mode_256;
    fast_mode_256 = true;
    defer fast_mode_256 = previous;
    var block = [_]u8{0xff} ** 210;
    block[208..210].* = .{ 0, 0x3c };
    const tensor = Tensor{ .data = &block, .kind = 14, .rows = 1, .cols = 256 };
    var result: [1]f32 = undefined;
    for ([_]u8{ 0, 255 }) |packed_weight| {
        @memset(block[0..192], packed_weight);
        for ([_]i8{ -128, 127 }) |multiplier| {
            @memset(block[192..208], @as(u8, @bitCast(multiplier)));
            for ([_]i32{ 1905, -1905 }) |input_value| {
                const input = [_]f32{@floatFromInt(input_value)} ** 256;
                tensor.matvec(&input, &result);
                const w: i32 = if (packed_weight == 0) -32 else 31;
                const expected: f32 = @floatFromInt(256 * input_value * w * multiplier);
                try std.testing.expectEqual(expected, result[0]);
            }
        }
    }
}
