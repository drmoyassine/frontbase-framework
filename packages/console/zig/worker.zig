//! Worker instances borrow the coordinator's shared memory and their own stack.
const kernels = @import("kernels.zig");

export fn computeRows(job: *const kernels.RowsJob, start: usize, end: usize) void {
    kernels.compute(job, start, end);
}
