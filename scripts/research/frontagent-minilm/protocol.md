# MiniLM weight experiment

Use the pinned encoder, ONNX Runtime CPU, one inference at a time, one intra-op and inter-op thread, a 2,304 MiB available-memory floor, and separate feature arrays. Do not alter production graphs or indexes. No training, model download, LFM decoding, production promotion or hosted evaluation.

Use 912 old references throughout, comprising the 336 initial cases, 400 3.0A+ cases and 176 contrast examples. Hold the 3.0B.1 feature extraction, kernel weights, legal operations, regularization, 0.44 missing-information cutoff and unique-row isolation fixed. Never include the 960 scored prompts in the 912 support cases. Distinguish source errors from interpreting a valid row incorrectly. Hit requires correct operation and matching scope, with explicit abstention when facts are missing. The existing fixture checks validate every operation and expected calculator answer.

1. Explore on the 400 previous challenge items. Use the reference activations alone to derive weight changes. Check the fast last-layer simulations in actual edited ONNX graphs. Screen targeted attention output gains and combinations in complete encoder runs. Preserve failures.
2. Compare the short list on 400 transfer and 160 follow-up items. These are development regressions. Select the highest minimum category proportion across all three banks, followed by combined exact count, fewer unsupported guesses, then fewer modified coordinates. Include stock as an eligible choice. Retain the best edited graph as an experimental comparison even if stock wins. A shuffled version of the targeted edit is a negative control.
3. Lock the choice before scoring a new bank of 400, with 25 templates per category, four domain variants per template. Use paired scoring and template-level uncertainty estimates. For qualification require at least 95/100 in each category and zero wrong-source selections on the unseen bank. Do not tune on that bank.
4. After the primary test, measure example coverage separately with some and all wording families represented in a disposable reference library. Reuse examples from a different domain only. These measurements cannot qualify a candidate on new wording.

A pure MiniLM benchmark has no generative context window or KV cache. Keep the previous single-threaded encoder settings. The earlier six-thread 4K settings apply only to the Mini decoder.
