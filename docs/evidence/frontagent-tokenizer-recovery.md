# Study in USA MiniLM recovery

On December 15, 2026, Study in USA returned HTTP 502 on repeated tokenizer requests after [PR #64](https://github.com/drmoyassine/frontbase-framework/pull/64). Its signed-in browser Qwen profile could still use granted tools. The frontend and WASM assets matched local bytes. The upstream tokenizer was valid. The failing response metadata inside the Worker was not observed directly.

[PR #65](https://github.com/drmoyassine/frontbase-framework/pull/65) replaces the upstream HEAD precondition for the whole tokenizer with a bounded GET, enforcing both the decoded length and SHA-256. Locally the route returned the expected 711,661 bytes with Content-Length omitted. Corrupt, incomplete and oversized responses failed. Workspace model checks, nine HTTP mutation checks, recursive checks and builds, the original console build, asset validation and host smokes passed.

Cloudflare version `71ae1e7d-3ef7-407f-9124-f069cbb70518` replaced PR #64 version `0414732b-ef0c-4a6e-b33c-2b106fca70b5` on Study in USA only. The isolated build used backend source `50fadb6c` and the original PR #64 console. A zero-traffic probe and 100% verification both passed, preserving 23 bindings. The final generated Vercel entry in this PR references the original console as well. The VPS remained on PR #64.

In the same browser, **Retry MiniLM** advanced from tokenizer to encoder and reported both model and MiniLM ready. The Test panel used published workspace revision 1, browser Qwen3.5-0.8B, 4K and six compute threads. Both requests reported MiniLM ready.

| Prompt | Observed | First text | Total |
| --- | --- | --- | --- |
| What is the current time? | One local_date call, tool result, second model pass and correct local time | 50.97 s | 56.75 s |
| Count to ten in English without tools | No tool execution, partial output seen before completion, all ten words in order | 37.18 s | 48.70 s |

These are end-to-end UI timings including model preparation. They establish recovery of the router and still show high browser latency. No agent revision was published, and the offline forms work was excluded from the deployment.
