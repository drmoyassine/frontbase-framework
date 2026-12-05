//! Single-threaded CPU kernels for the Frontbase WASM engine.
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

pub const Tensor = struct {
    data: [*]const u8,
    kind: u32,
    cols: usize,
    rows: usize,

    pub fn matvec(self: Tensor, input: []const f32, output: []f32) void {
        std.debug.assert(input.len == self.cols and output.len == self.rows);
        switch (self.kind) {
            inline 0, 1, 8, 12, 13, 14 => |kind| {
                const stride = rowBytes(kind, self.cols).?;
                for (output, 0..) |*value, i| value.* = transformRow(kind, true, self.data + i * stride, self.cols, input, &.{});
            },
            else => unreachable,
        }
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
    try std.testing.expectEqual(@as(f32, -8), sum[0]);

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
