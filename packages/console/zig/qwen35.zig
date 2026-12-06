//! Qwen3.5 CPU decoder for the Frontbase Q4_K_M model profile.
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
const max_pages = max_context / chunk_size;
const PageTable = [max_pages]?*Page;
const CacheSlot = struct {
    pages: PageTable = .{null} ** max_pages,
    count: usize = 0,
    state: ?*@TypeOf(recurrence) = null,
    checkpoint: usize = 0,
    context: usize = 0,
};
var slots = [2]CacheSlot{ .{}, .{} };
var active_slot: usize = 0;
var reserved_pages: usize = 0;
var free_pages: [max_pages]*Page = undefined;
var free_count: usize = 0;
// A KV page is exactly 48 WASM pages. The general allocator rounds it to 64.
// Only the coordinator grows memory. Keep these blocks for reuse across resets,
// just as the WASM heap itself retains its high-water size.
fn growPageBlock(comptime T: type) ?*T {
    const wasm_page = std.wasm.page_size;
    const n = comptime std.math.divCeil(usize, @sizeOf(T), wasm_page) catch unreachable;
    const start = @wasmMemoryGrow(0, n);
    if (start < 0) return null;
    return @ptrFromInt(@as(usize, @intCast(start)) * wasm_page);
}

const Delta = struct {
    history: [3][conv_channels]f32,
    state: [delta_heads][delta_dim][delta_dim]f32,
};
var recurrence: [layers / 4 * 3]Delta = undefined;
var scores: [max_context]f32 = undefined;
var logits: [vocab]f32 = undefined;
var rope_cos: [32]f32 = undefined;
var rope_sin: [32]f32 = undefined;

// A conversation's cached states belong to one arithmetic mode.
export fn setFastMode(mode: u32) i32 {
    if (mode > 1) return -1;
    const fast = mode == 1;
    if (fast != kernels.fast_mode_256 and position != 0) return -1;
    kernels.fast_mode_256 = fast;
    return 0;
}

export fn resetModel(ctx: u32) i32 {
    if (ctx == 0 or ctx > max_context or globals[0] == null or globals[1] == null) return -1;
    for (&tensors, 0..) |*block, i| for (block, 0..) |entry, s| {
        if (used(i, s) and entry == null) return -1;
    };
    releaseCacheSlot(@intCast(active_slot));
    @memset(std.mem.asBytes(&recurrence), 0);
    capacity = ctx;
    position = 0;
    initialized = true;
    return 0;
}

fn trimPages(slot: *CacheSlot, positions: usize) void {
    const keep = (positions + chunk_size - 1) / chunk_size;
    while (slot.count > keep) {
        slot.count -= 1;
        free_pages[free_count] = slot.pages[slot.count].?;
        free_count += 1;
        slot.pages[slot.count] = null;
    }
}

export fn releaseCacheSlot(id: u32) void {
    if (id >= slots.len) return;
    const slot = &slots[id];
    trimPages(slot, 0);
    slot.checkpoint = 0;
    slot.context = 0;
    if (id == active_slot) {
        capacity = 0;
        position = 0;
    }
}

export fn selectCacheSlot(id: u32) i32 {
    if (id >= slots.len) return -1;
    if (active_slot != id) {
        // The old slot retains exactly its restorable prefix. Decode-only tail
        // pages can immediately be reused by the next conversation.
        trimPages(&slots[active_slot], slots[active_slot].checkpoint);
        active_slot = id;
        position = 0;
        capacity = 0;
    }
    return 0;
}

fn acquirePage() ?*Page {
    if (free_count == 0 and reserved_pages < max_pages) {
        if (growPageBlock(Page)) |page| {
            reserved_pages += 1;
            return page;
        }
    }
    // The two conversations share at most one full window of KV pages. Reclaim
    // the inactive snapshot if a long active prompt needs its capacity.
    if (free_count == 0) releaseCacheSlot(@intCast(1 - active_slot));
    if (free_count == 0) return null;
    free_count -= 1;
    return free_pages[free_count];
}

export fn savePromptState() i32 {
    if (!initialized or position == 0) return -1;
    const slot = &slots[active_slot];
    const saved = slot.state orelse growPageBlock(@TypeOf(recurrence)) orelse return -1;
    slot.state = saved;
    @memcpy(std.mem.asBytes(saved), std.mem.asBytes(&recurrence));
    slot.checkpoint = position;
    slot.context = capacity;
    return @intCast(position);
}

export fn restorePromptState() i32 {
    const slot = &slots[active_slot];
    if (slot.checkpoint == 0) return -1;
    @memcpy(std.mem.asBytes(&recurrence), std.mem.asBytes(slot.state.?));
    position = slot.checkpoint;
    capacity = slot.context;
    return @intCast(position);
}

export fn kvPageBytes() usize { return @sizeOf(Page); }
export fn kvReservedPages() usize { return reserved_pages; }
export fn kvFreePages() usize { return free_count; }
export fn slotPages(id: u32) usize { return if (id < slots.len) slots[id].count else 0; }
export fn slotPositions(id: u32) usize {
    return if (id == active_slot) position else if (id < slots.len) slots[id].checkpoint else 0;
}
export fn slotCheckpoint(id: u32) usize { return if (id < slots.len) slots[id].checkpoint else 0; }
export fn checkpointBufferBytes() usize {
    var n: usize = 0;
    for (&slots) |slot| {
        if (slot.state != null) n += std.mem.alignForward(usize, @sizeOf(@TypeOf(recurrence)), std.wasm.page_size);
    }
    return n;
}
export fn modelAllocationCount() usize { return num_regions; }
export fn modelAllocationBytes() usize {
    var bytes: usize = 0;
    for (model_regions[0..num_regions]) |r| bytes += r.length;
    return bytes;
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
    return &slots[active_slot].pages[pos / chunk_size].?[layer / 4][pos % chunk_size];
}

fn attend(layer: usize, pos: usize, queries: *[query_heads * head * 2]f32, attended: *[query_heads * head]f32) void {
    const kv = cached(layer, pos);
    for (0..kv_heads) |h| {
        const k = kv.k[h * head ..][0..head];
        norm(k, tensor(layer, .k_norm));
        rope(k);
    }
    for (0..query_heads) |h| {
        const q = queries[h * head * 2 ..][0..head];
        const gate = queries[h * head * 2 + head ..][0..head];
        const out = attended[h * head ..][0..head];
        norm(q, tensor(layer, .q_norm));
        rope(q);
        const offset = (h / (query_heads / kv_heads)) * head;
        var peak: f32 = -math.inf(f32);
        for (0..pos + 1) |i| {
            scores[i] = dot(q, cached(layer, i).k[offset..][0..head]) / 16.0;
            peak = @max(peak, scores[i]);
        }
        @memset(out, 0);
        var denom: f32 = 0;
        for (scores[0 .. pos + 1], 0..) |score, i| {
            const p = @exp(score - peak);
            denom += p;
            for (out, cached(layer, i).v[offset..][0..head]) |*y, v| y.* += p * v;
        }
        for (out, gate) |*value, g| value.* *= sigmoid(g) / denom;
    }
}

fn updateDelta(layer: usize, pos: usize, mixture: *[conv_channels]f32, z: *[inner]f32, a: *[delta_heads]f32, b: *[delta_heads]f32) void {
    const memory = &recurrence[layer - layer / 4];
    const weights = floats(tensor(layer, .conv));
    const oldest = pos % 3;
    for (mixture, 0..) |*cur, i| {
        const w = weights[i * 4 ..][0..4];
        const y = w[0] * memory.history[oldest][i] + w[1] * memory.history[(oldest + 1) % 3][i] +
            w[2] * memory.history[(oldest + 2) % 3][i] + w[3] * cur.*;
        memory.history[oldest][i] = cur.*;
        cur.* = silu(y);
    }
    for (0..delta_heads) |h| {
        const q = mixture[h * delta_dim ..][0..delta_dim];
        const k = mixture[inner + h * delta_dim ..][0..delta_dim];
        const v = mixture[2 * inner + h * delta_dim ..][0..delta_dim];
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
}

export fn logitsPtr() u32 {
    return @intFromPtr(&logits);
}

const batch_size = kernels.max_batch;
var tokens: [batch_size]u32 = undefined;
var hidden: [batch_size][width]f32 = undefined;
var normalized: [batch_size][width]f32 = undefined;
var residuals: [batch_size][width]f32 = undefined;
var gates: [batch_size][ff]f32 = undefined;
var ups: [batch_size][ff]f32 = undefined;
var qg: [batch_size][query_heads * head * 2]f32 = undefined;
var combined: [batch_size][query_heads * head]f32 = undefined;
var keys: [batch_size][kv_heads * head]f32 = undefined;
var values: [batch_size][kv_heads * head]f32 = undefined;
var mixed: [batch_size][conv_channels]f32 = undefined;
var zs: [batch_size][inner]f32 = undefined;
var alphas: [batch_size][delta_heads]f32 = undefined;
var betas: [batch_size][delta_heads]f32 = undefined;

fn flat(comptime cols: usize, data: *[batch_size][cols]f32, count: usize) []f32 {
    return @as([*]f32, @ptrCast(data))[0 .. count * cols];
}

fn updateRope(pos: usize) void {
    for (0..32) |i| {
        const angle = @as(f32, @floatFromInt(pos)) * math.pow(f32, 1.0e7, -@as(f32, @floatFromInt(i)) / 32.0);
        rope_cos[i] = @cos(angle);
        rope_sin[i] = @sin(angle);
    }
}

fn attentionBatch(layer: usize, count: usize) void {
    const inputs = flat(width, &normalized, count);
    tensor(layer, .query).matBatch(inputs, flat(query_heads * head * 2, &qg, count), count);
    tensor(layer, .key).matBatch(inputs, flat(kv_heads * head, &keys, count), count);
    tensor(layer, .value).matBatch(inputs, flat(kv_heads * head, &values, count), count);
    for (0..count) |t| {
        const pos = position + t;
        const kv = cached(layer, pos);
        kv.k = keys[t];
        kv.v = values[t];
        updateRope(pos);
        attend(layer, pos, &qg[t], &combined[t]);
    }
    tensor(layer, .attn_output).matBatch(flat(query_heads * head, &combined, count), flat(width, &residuals, count), count);
}

fn deltaBatch(layer: usize, count: usize) void {
    const inputs = flat(width, &normalized, count);
    tensor(layer, .qkv).matBatch(inputs, flat(conv_channels, &mixed, count), count);
    tensor(layer, .z).matBatch(inputs, flat(inner, &zs, count), count);
    tensor(layer, .alpha).matBatch(inputs, flat(delta_heads, &alphas, count), count);
    tensor(layer, .beta).matBatch(inputs, flat(delta_heads, &betas, count), count);
    for (0..count) |t| updateDelta(layer, position + t, &mixed[t], &zs[t], &alphas[t], &betas[t]);
    tensor(layer, .delta_output).matBatch(flat(inner, &zs, count), flat(width, &residuals, count), count);
}

export fn tokenBuffer() u32 {
    return @intFromPtr(&tokens);
}

export fn step(token: u32, want_logits: u32) i32 {
    tokens[0] = token;
    return prefill(1, want_logits);
}

export fn prefill(count: u32, want_logits: u32) i32 {
    if (!initialized or count == 0 or count > batch_size or count > capacity - position) return -1;
    // Validate the entire chunk before changing the autoregressive state.
    for (tokens[0..count]) |id| if (id >= vocab) return -1;
    for (tokens[0..count], 0..) |id, t| {
        const p = (position + t) / chunk_size;
        const slot = &slots[active_slot];
        if (slot.pages[p] == null) {
            slot.pages[p] = acquirePage() orelse return -1;
            slot.count += 1;
        }
        globals[0].?.row(id, &hidden[t]);
    }
    for (0..layers) |layer| {
        for (0..count) |t| kernels.rmsNorm(&hidden[t], floats(tensor(layer, .attn_norm)), &normalized[t], eps);
        if (layer % 4 == 3) attentionBatch(layer, count) else deltaBatch(layer, count);
        for (0..count) |t| {
            for (&hidden[t], &residuals[t]) |*x, r| x.* += r;
            kernels.rmsNorm(&hidden[t], floats(tensor(layer, .post_norm)), &normalized[t], eps);
        }
        const inputs = flat(width, &normalized, count);
        const gate = flat(ff, &gates, count);
        const up = flat(ff, &ups, count);
        tensor(layer, .ffn_gate).matBatch(inputs, gate, count);
        tensor(layer, .ffn_up).matBatch(inputs, up, count);
        for (gate, up) |*g, u| g.* = silu(g.*) * u;
        tensor(layer, .ffn_down).matBatch(gate, flat(width, &residuals, count), count);
        for (0..count) |t| {
            for (&hidden[t], &residuals[t]) |*x, r| x.* += r;
        }
    }
    position += count;
    if (want_logits == 0) return 0;
    kernels.rmsNorm(&hidden[count - 1], floats(globals[1].?), &normalized[count - 1], eps);
    (globals[2] orelse globals[0].?).matvec(&normalized[count - 1], &logits);
    var best: usize = 0;
    for (&logits, 0..) |score, i| {
        if (!math.isFinite(score)) return -1;
        if (score > logits[best]) best = i;
    }
    return @intCast(best);
}

// Each helper instance owns a downward-growing WASM stack in coordinator memory.
// Only its computeRows export runs concurrently; the model state is serialized.
var worker_stacks: [if (kernels.sharedTarget()) 5 else 0][65536]u8 align(16) = undefined;
export fn workerStackTop(index: usize) usize {
    if (index >= worker_stacks.len) return 0;
    return @intFromPtr(&worker_stacks[index]) + worker_stacks[index].len;
}
export fn computeRows(job: *const kernels.RowsJob, start: usize, end: usize) void {
    kernels.compute(job, start, end);
}
