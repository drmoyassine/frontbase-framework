# FrontAgent 3.0B local research protocol

Source at dc5b7069 plus the local research scripts. Use only the pinned stock Mini on CPU, greedy, 4,096 context and six threads, with serial one-thread frozen MiniLM. Keep at least 2 GiB available. No browser log may hold prose, a generated draft, or raw tool inputs. All questions are synthetic and offline. No write operations or external calls.

## Selection rule frozen before the 400 fresh challenge predictions

Use all 336 earlier screening rows plus the original 400 retained questions as support. Mask numeric literals before MiniLM. Compare mean, quantity, neighbor, tail and word similarity. Use the square3 recipe chosen in the earlier development cross-validation. Always pass only the uniquely matched record to each scorer. Keep all integer-valid candidates and UNKNOWN in the grammar.

1. Count the 336-only reference and 736-reference retriever, and a fixed 0.12 penalty on UNKNOWN as a sensitivity control.
2. When the top-two score margin is strictly below 0.10, ask stock Mini independently. Otherwise retain the retrieval choice. Mini sees the scoped question, never the ranking or key. Accept the second candidate only when Mini selects it. Retain the first otherwise. A low-margin rule is a research comparison and cannot authorize an action.
3. Compare no draft, a fixed acknowledgment in place of generated text, and a 16-token maximum. The 16-token limit won the preliminary 16-case sweep. The acknowledgment controls for a change in message structure. Rotate the order of arms. Retain all responses, including refusals. Each conditional arm is scored over all 400 questions. Time the actual decoder calls separately.
4. Stop at this screen if no arm reaches 95/100 in every category with zero wrong rows. Preserve the questions for regression. A pass would require independent replications and adjacent checks before changing any default.

Challenge SHA-256 `4d3f6f111307da34428bff41cf664eaf3856e5d71a78981eeb1e20bfd1000b2b`. Scorer SHA-256 for the keyed challenge data `4f42bf4ca7b6bc3259e85193dfa1aa9d163e6f2d28acec4a396ae849eb3ad33b`. The 400 items represent 100 templates crossed with four domains. The challenge contains 397 distinct questions after number masking, including some identical missing-data questions. Treat templates as clusters when interpreting results.
