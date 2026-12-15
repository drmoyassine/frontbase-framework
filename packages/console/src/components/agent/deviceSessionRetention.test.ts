import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDeviceSessionRetention, localSessionRetentionMs } from './deviceSessionRetention';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('releases a parked session at the deadline without waiting for another turn', async () => {
    const lease = createDeviceSessionRetention();
    const close = vi.fn();
    await lease.get(async () => ({close,generate:vi.fn()}));
    lease.pause();
    await vi.advanceTimersByTimeAsync(localSessionRetentionMs - 1);
    expect(close).not.toHaveBeenCalled();
    lease.pause();
    await vi.advanceTimersByTimeAsync(1);
    expect(close).toHaveBeenCalledTimes(1);
});

it('resuming cancels the old deadline and closing the chat releases its lease', async () => {
    const lease = createDeviceSessionRetention();
    const create = vi.fn(async () => ({close:vi.fn(),generate:vi.fn()}));
    const session = await lease.get(create);
    lease.pause();
    await vi.advanceTimersByTimeAsync(localSessionRetentionMs - 1);
    lease.resume();
    await vi.advanceTimersByTimeAsync(1);
    expect(await lease.get(create)).toBe(session);
    expect(create).toHaveBeenCalledTimes(1);
    lease.close();
    await Promise.resolve();
    expect(session.close).toHaveBeenCalledTimes(1);
});

it.each([0, 3, 15, 90])('honors a %i minute park within the device ceiling', async minutes => {
    const lease = createDeviceSessionRetention();
    const close = vi.fn();
    await lease.get(async () => ({close,generate:vi.fn()}));
    lease.pause(minutes);
    if (minutes) {
        await vi.advanceTimersByTimeAsync(Math.min(minutes,15) * 60000 - 1);
        expect(close).not.toHaveBeenCalled();
    }
    await vi.advanceTimersByTimeAsync(1);
    expect(close).toHaveBeenCalledOnce();
});
