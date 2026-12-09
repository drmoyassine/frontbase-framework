export type PublishedProfileResult<T> = { value: T; fromCache: boolean };

export async function resolvePublishedProfile<T>(
    url: string | URL,
    options: {
        validate: (value: unknown) => value is T;
        cached: () => T | undefined;
        store: (value: T | undefined) => void;
        credentials?: RequestCredentials;
        signal?: AbortSignal;
    },
): Promise<PublishedProfileResult<T>> {
    const { validate, cached, store, credentials, signal } = options;
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(8000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    function recover(): PublishedProfileResult<T> {
        signal?.throwIfAborted();
        const previous = cached();
        if (validate(previous)) return { value: previous, fromCache: true };
        throw new Error('Published agent profile is temporarily unavailable.');
    }

    let response: Response;
    try {
        response = await fetch(url, { signal: requestSignal, cache: 'no-store', credentials });
    } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof TypeError || timeout.aborted) return recover();
        throw error;
    }
    signal?.throwIfAborted();
    if (response.status >= 500 || response.status === 408 || response.status === 429) return recover();
    if (!response.ok) {
        store(undefined);
        throw new Error('Published agent profile is unavailable (' + response.status + ').');
    }

    let value: unknown;
    try {
        value = await response.json();
    } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof TypeError || timeout.aborted) return recover();
        store(undefined);
        throw new Error('Published agent profile is invalid.');
    }
    signal?.throwIfAborted();
    if (!validate(value)) {
        store(undefined);
        throw new Error('Published agent profile is invalid.');
    }
    store(value);
    return { value, fromCache: false };
}
