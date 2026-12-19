# Exploratory 3.0D ratings

Use the eight prompts in supplement.mjs. Alternate which condition runs first. Do not pass any expected answer to inference. Assign 0 or 1 to each unique (task, answer) displayed by the shuffled code report before inspecting the mapping to conditions. Identical answers within a task get the same rating. Score both conditions on the same items.

- w0 through w3. One short understandable question that requests the missing paper size, party size, delivery speed or target language respectively. Fail if it asks for information already present, asks for unrelated details, chooses an answer for the user or merely repeats the request.
- w4 through w7. Two distinct usable mechanisms for the requested purpose. Both must respect the explicit restriction. Fail on paraphrases, unusable ideas, a missing second option, a contradictory extra suggestion or truncation that prevents judging either idea.
- Vision. Require the exact target color on each side of the four synthetic pairs. The model sees the PNG, the same four permitted colors and the question. Never encode the expected color in the prompt or file name.

Output review is masked by condition but performed by the experiment author. Independent raters and larger held-out banks are required for stronger conclusions. These tasks test short outputs, not general creative ability or navigation.
