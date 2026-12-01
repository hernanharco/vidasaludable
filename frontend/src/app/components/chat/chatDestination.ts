/**
 * Single source for where the landing sends a visitor into the chat.
 *
 * Two call sites existed with two mechanisms: `ChatLauncher` and
 * `AgentChatCta` navigate through the router, while the hero renders a plain
 * anchor that must work before the SPA mounts. The absolute URL is derived
 * from the path, so moving the chat route is one edit here instead of two
 * unrelated ones (review advisory `R2-two-chat-navigation-paths`).
 */
export const CHAT_PATH = "/chat";

/** Absolute form for anchors that must resolve without the router. */
export const CHAT_PUBLIC_URL = `https://vidasaludable.rincom.es${CHAT_PATH}`;
