/** A fixed, credential-free Gradio app. Only the decorated generator leases a GPU. */
export const spaceReplyTokens = 512;
export const spaceModel = 'Qwen/Qwen3-1.7B';
export const spaceFiles:Record<string,string> = {
    'README.md': [
        '---', 'title: Frontbase Qwen', 'sdk: gradio', 'sdk_version: 5.49.1',
        'app_file: app.py', "python_version: '3.10'", '---', 'Qwen3-1.7B for Frontbase Workspace Agent.',
    ].join('\n'),
    'requirements.txt': 'torch==2.8.0\ntransformers==4.57.1\naccelerate>=1,<2\nspaces\n',
    'app.py': `import json
from threading import Thread

import gradio as gr
import spaces
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, TextIteratorStreamer

MODEL = "Qwen/Qwen3-1.7B"
tokenizer = AutoTokenizer.from_pretrained(MODEL)
model = AutoModelForCausalLM.from_pretrained(MODEL, torch_dtype=torch.bfloat16).to("cuda").eval()

@spaces.GPU(duration=75)
def chat(history):
    messages = json.loads(history)
    prompt = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)
    inputs = tokenizer(prompt, return_tensors="pt", add_special_tokens=False).to("cuda")
    if inputs.input_ids.shape[1] > 4096:
        raise gr.Error("This preset accepts up to 4096 input tokens.")
    streamer = TextIteratorStreamer(tokenizer, skip_prompt=True, skip_special_tokens=True, timeout=65)
    errors = []
    def generate():
        try:
            with torch.inference_mode():
                model.generate(**inputs, streamer=streamer, max_new_tokens=${spaceReplyTokens}, do_sample=False)
        except Exception as error:
            errors.append(error)
            streamer.end()
    worker = Thread(target=generate, daemon=True)
    worker.start()
    answer = ""
    try:
        for part in streamer:
            if part:
                answer += part
                yield answer
    finally:
        worker.join()
    if errors:
        raise gr.Error("Model generation failed.") from errors[0]

gr.Interface(fn=chat, inputs=gr.Textbox(label="Conversation JSON"), outputs=gr.Textbox(label="Reply"),
             api_name="chat", flagging_mode="never").queue().launch()
`,
};
