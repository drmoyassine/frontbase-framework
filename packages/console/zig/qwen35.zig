//! Qwen3.5 single-token CPU decoder for the Frontbase Q4_K_M model profile.
//! Adapted from scripts/qwen35/ref_numpy.py in alesha-pro/llm.asm (MIT).
//! GGUF stores the final normalization weights and the transformed SSM decay.
const std = @import("std");
const math = std.math;
const kernels = @import("kernels.zig");
const Tensor = kernels.Tensor;
const allocator = std.heap.wasm_allocator;

const width = 1024;
const ff = 3584;
const layers = 24;
const vocab = 248320;
const head = 256;
const kv_heads = 2;
const query_heads = 8;
const delta_heads = 16;
const delta_dim = 128;
const inner = delta_dim * delta_heads;
const conv_channels = 3 * inner;
const eps = 1.0e-6;
const max_context = 32768;
const chunk_size = 128;

const Slot = enum(u32) {
    attn_norm,
    post_norm,
    ffn_gate,
    ffn_up,
    ffn_down,
    query,
    key,
    value,
    attn_output,
    q_norm,
    k_norm,
    qkv,
    z,
    alpha,
    beta,
    conv,
    decay,
    dt_bias,
    delta_norm,
    delta_output,
};
const Shape = struct { cols: u32, rows: u32 = 1 };
const shapes = [_]Shape{
    .{ .cols = width },                             .{ .cols = width },                                 .{ .cols = width, .rows = ff },              .{ .cols = width, .rows = ff },
    .{ .cols = ff, .rows = width },                 .{ .cols = width, .rows = query_heads * head * 2 }, .{ .cols = width, .rows = kv_heads * head }, .{ .cols = width, .rows = kv_heads * head },
    .{ .cols = query_heads * head, .rows = width }, .{ .cols = head },                                  .{ .cols = head },                           .{ .cols = width, .rows = conv_channels },
    .{ .cols = width, .rows = inner },              .{ .cols = width, .rows = delta_heads },            .{ .cols = width, .rows = delta_heads },     .{ .cols = 4, .rows = conv_channels },
    .{ .cols = delta_heads },                       .{ .cols = delta_heads },                           .{ .cols = delta_dim },                      .{ .cols = inner, .rows = width },
};
var tensors = [_][shapes.len]?Tensor{.{null} ** shapes.len} ** layers;
var globals: [3]?Tensor = .{ null, null, null };
var initialized = false;
var position: usize = 0;
var capacity: usize = 0;
var model_regions: [512]struct { start: u32, length: u32 } = undefined;
var num_regions: usize = 0;

export fn reserve(bytes: u32) u32 {
    if (bytes == 0 or num_regions == model_regions.len or initialized) return 0;
    const block = allocator.alignedAlloc(u8, 16, bytes) catch return 0;
    const start: u32 = @intFromPtr(block.ptr);
    model_regions[num_regions] = .{ .start = start, .length = bytes };
    num_regions += 1;
    return start;
}

export fn registerTensor(layer: u32, slot: u32, ptr: u32, kind: u32, cols: u32, rows: u32) i32 {
    if (initialized or layer > layers or ptr % 4 != 0) return -1;
    const shape: Shape = if (layer == layers) switch (slot) {
        0, 2 => .{ .cols = width, .rows = vocab },
        1 => .{ .cols = width },
        else => return -1,
    } else if (slot < shapes.len and used(layer, slot)) shapes[slot] else return -1;
    if (shape.cols != cols or shape.rows != rows) return -1;
    const row_bytes = switch (kind) {
        0 => cols * 4,
        8 => if (cols % 32 == 0) cols / 32 * 34 else return -1,
        12, 13, 14 => if (cols % 256 == 0) cols / 256 * @as(u32, switch (kind) {
            12 => 144,
            13 => 176,
            else => 210,
        }) else return -1,
        else => return -1,
    };
    if ((rows == 1 or (layer < layers and slot == @intFromEnum(Slot.conv))) and kind != 0) return -1;
    const end = @as(u64, ptr) + @as(u64, row_bytes) * rows;
    for (model_regions[0..num_regions]) |region| {
        if (ptr >= region.start and end <= @as(u64, region.start) + region.length) break;
    } else return -1;
    const dest = if (layer == layers) &globals[slot] else &tensors[layer][slot];
    if (dest.* != null) return -1;
    dest.* = .{ .data = @ptrFromInt(ptr), .kind = kind, .cols = cols, .rows = rows };
    return 0;
}

fn used(layer: usize, slot: usize) bool {
    return slot <= 4 or (if (layer % 4 == 3) slot <= 10 else slot >= 11);
}
fn tensor(layer: usize, slot: Slot) Tensor {
    return tensors[layer][@intFromEnum(slot)].?;
}
fn floats(t: Tensor) []const f32 {
    return @as([*]const f32, @ptrCast(@alignCast(t.data)))[0 .. t.cols * t.rows];
}

// Cache pages are allocated as the prompt grows. Reserving 32K positions must
// not commit hundreds of MiB for a short conversation.
const KV = struct { k: [kv_heads * head]f32, v: [kv_heads * head]f32 };
const Page = [layers / 4][chunk_size]KV;
var pages = [_]?*Page{null} ** (max_context / chunk_size);
const Delta = struct {
    history: [3][conv_channels]f32,
    state: [delta_heads][delta_dim][delta_dim]f32,
};
var recurrence: [layers / 4 * 3]Delta = undefined;
var scores: [max_context]f32 = undefined;
var logits: [vocab]f32 = undefined;
var rope_cos: [32]f32 = undefined;
var rope_sin: [32]f32 = undefined;

export fn resetModel(ctx: u32) i32 {
    if (ctx == 0 or ctx > max_context or globals[0] == null or globals[1] == null) return -1;
    for (&tensors, 0..) |*block, i| for (block, 0..) |entry, s| {
        if (used(i, s) and entry == null) return -1;
    };
    for (&pages) |*page| {
        if (page.*) |allocated| allocator.destroy(allocated);
        page.* = null;
    }
    @memset(std.mem.asBytes(&recurrence), 0);
    capacity = ctx;
    position = 0;
    initialized = true;
    return 0;
}

fn sigmoid(x: f32) f32 {
    return 1.0 / (1.0 + @exp(-x));
}
fn silu(x: f32) f32 {
    return x * sigmoid(x);
}
fn norm(x: []f32, weights: Tensor) void {
    kernels.rmsNorm(x, floats(weights), x, eps);
}
fn dot(a: []const f32, b: []const f32) f32 {
    var acc: f32 = 0;
    for (a, b) |x, y| acc += x * y;
    return acc;
}
fn rope(x: []f32) void {
    for (rope_cos, rope_sin, 0..) |c, s, i| {
        const a = x[i];
        const b = x[i + 32];
        x[i] = a * c - b * s;
        x[i + 32] = b * c + a * s;
    }
}
fn cached(layer: usize, pos: usize) *KV {
    return &pages[pos / chunk_size].?[layer / 4][pos % chunk_size];
}

fn attention(layer: usize, input: []const f32, output: []f32) void {
    var qg: [query_heads * head * 2]f32 = undefined;
    var combined: [query_heads * head]f32 = undefined;
    tensor(layer, .query).matvec(input, &qg);
    const kv = cached(layer, position);
    tensor(layer, .key).matvec(input, &kv.k);
    tensor(layer, .value).matvec(input, &kv.v);
    for (0..kv_heads) |h| {
        const k = kv.k[h * head ..][0..head];
        norm(k, tensor(layer, .k_norm));
        rope(k);
    }
    for (0..query_heads) |h| {
        const q = qg[h * head * 2 ..][0..head];
        const gate = qg[h * head * 2 + head ..][0..head];
        const out = combined[h * head ..][0..head];
        norm(q, tensor(layer, .q_norm));
        rope(q);
        const offset = (h / (query_heads / kv_heads)) * head;
        var peak: f32 = -math.inf(f32);
        for (0..position + 1) |i| {
            scores[i] = dot(q, cached(layer, i).k[offset..][0..head]) / 16.0;
            peak = @max(peak, scores[i]);
        }
        @memset(out, 0);
        var denom: f32 = 0;
        for (scores[0 .. position + 1], 0..) |score, i| {
            const p = @exp(score - peak);
            denom += p;
            for (out, cached(layer, i).v[offset..][0..head]) |*y, v| y.* += p * v;
        }
        for (out, gate) |*value, g| value.* *= sigmoid(g) / denom;
    }
    tensor(layer, .attn_output).matvec(&combined, output);
}

fn deltaAttention(layer: usize, input: []const f32, output: []f32) void {
    const memory = &recurrence[layer - layer / 4];
    var mixed: [conv_channels]f32 = undefined;
    var z: [inner]f32 = undefined;
    var a: [delta_heads]f32 = undefined;
    var b: [delta_heads]f32 = undefined;
    tensor(layer, .qkv).matvec(input, &mixed);
    tensor(layer, .z).matvec(input, &z);
    tensor(layer, .alpha).matvec(input, &a);
    tensor(layer, .beta).matvec(input, &b);
    const weights = floats(tensor(layer, .conv));
    const oldest = position % 3;
    for (&mixed, 0..) |*cur, i| {
        const w = weights[i * 4 ..][0..4];
        const y = w[0] * memory.history[oldest][i] + w[1] * memory.history[(oldest + 1) % 3][i] +
            w[2] * memory.history[(oldest + 2) % 3][i] + w[3] * cur.*;
        memory.history[oldest][i] = cur.*;
        cur.* = silu(y);
    }
    for (0..delta_heads) |h| {
        const q = mixed[h * delta_dim ..][0..delta_dim];
        const k = mixed[inner + h * delta_dim ..][0..delta_dim];
        const v = mixed[2 * inner + h * delta_dim ..][0..delta_dim];
        const z_head = z[h * delta_dim ..][0..delta_dim];
        const qscale = 1.0 / @sqrt((dot(q, q) + eps) * delta_dim);
        const kscale = 1.0 / @sqrt(dot(k, k) + eps);
        const dt = a[h] + floats(tensor(layer, .dt_bias))[h];
        const softplus = if (dt > 20.0) dt else math.log1p(@exp(dt));
        const decay = @exp(floats(tensor(layer, .decay))[h] * softplus);
        const beta = sigmoid(b[h]);
        var prediction = [_]f32{0} ** delta_dim;
        const state = &memory.state[h];
        for (state, k) |*row, raw_key| {
            const key = raw_key * kscale;
            for (row, &prediction) |*s, *p| {
                s.* *= decay;
                p.* += key * s.*;
            }
        }
        for (&prediction, v) |*pred, value| pred.* = (value - pred.*) * beta;
        var y = [_]f32{0} ** delta_dim;
        for (state, k, q) |*row, raw_key, raw_query| {
            const key = raw_key * kscale;
            const query = raw_query * qscale;
            for (row, &prediction, &y) |*s, update, *out| {
                s.* += key * update;
                out.* += query * s.*;
            }
        }
        norm(&y, tensor(layer, .delta_norm));
        for (z_head, y) |*gate, out| gate.* = silu(gate.*) * out;
    }
    tensor(layer, .delta_output).matvec(&z, output);
}

export fn logitsPtr() u32 {
    return @intFromPtr(&logits);
}

export fn step(token: u32, want_logits: u32) i32 {
    if (!initialized or position >= capacity or token >= vocab) return -1;
    const p = position / chunk_size;
    if (pages[p] == null) pages[p] = allocator.create(Page) catch return -1;
    for (0..32) |i| {
        const angle = @as(f32, @floatFromInt(position)) * math.pow(f32, 1.0e7, -@as(f32, @floatFromInt(i)) / 32.0);
        rope_cos[i] = @cos(angle);
        rope_sin[i] = @sin(angle);
    }
    var x: [width]f32 = undefined;
    var n: [width]f32 = undefined;
    var residual: [width]f32 = undefined;
    var gate: [ff]f32 = undefined;
    var up: [ff]f32 = undefined;
    globals[0].?.row(token, &x);
    for (0..layers) |layer| {
        kernels.rmsNorm(&x, floats(tensor(layer, .attn_norm)), &n, eps);
        if (layer % 4 == 3) attention(layer, &n, &residual) else deltaAttention(layer, &n, &residual);
        for (&x, &residual) |*y, r| y.* += r;
        kernels.rmsNorm(&x, floats(tensor(layer, .post_norm)), &n, eps);
        tensor(layer, .ffn_gate).matvec(&n, &gate);
        tensor(layer, .ffn_up).matvec(&n, &up);
        for (&gate, &up) |*g, u| g.* = silu(g.*) * u;
        tensor(layer, .ffn_down).matvec(&gate, &residual);
        for (&x, &residual) |*y, r| y.* += r;
    }
    position += 1;
    if (want_logits == 0) return 0;
    kernels.rmsNorm(&x, floats(globals[1].?), &n, eps);
    (globals[2] orelse globals[0].?).matvec(&n, &logits);
    var best: usize = 0;
    for (&logits, 0..) |score, i| {
        if (!math.isFinite(score)) return -1;
        if (score > logits[best]) best = i;
    }
    return @intCast(best);
}
