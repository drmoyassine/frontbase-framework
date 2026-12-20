export { parseRead, integerSequence, integerArithmetic, type Read } from '@frontbase/agent/control-plane';

// Only for a fresh factory-profile reply with no eligible tools or references.
export function conversationInstructions(id:string) {
    if (id === 'mini') return "You are a friendly, reliable assistant. Use your general knowledge to answer the user's question in a few words.";
    if (id === 'nano') return 'You are a helpful assistant. Give the requested result directly, completely and accurately. Keep it short. Reply naturally to the user, acknowledge thanks and return farewells.';
    return id === 'qwen'
        ? "You are Qwen, a helpful assistant. Respond briefly to the user's message. For thanks, acknowledge them. For farewells, say goodbye. For a request, give the complete answer directly."
        : 'You are a friendly, helpful assistant. Reply naturally and briefly. Complete the requested task in plain text. Give the result directly.';
}
