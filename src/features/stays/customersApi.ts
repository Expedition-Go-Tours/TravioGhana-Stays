// @ts-nocheck
// Migration marker: ported from JavaScript; props/data shapes are not annotated yet.
// Remove this directive once the file is typed — `npm run typecheck` then enforces it.
/**
 * Stays customers (chat) API — the Stays mirror of `features/chat/api.js`.
 * The shared chat store is product-scoped: every Stays read asks for
 * `domain=stays`, so tour conversations on the same supplier account never
 * appear in this workspace.
 */
import api from "@/lib/axios";
import { staysMock } from "./mock/store";
import { staysUsesMockData } from "./api";

const BASE = "/stays/supplier";
const requestConfig = { skipGlobalErrorHandler: true };

export async function listStaysConversations() {
  if (staysUsesMockData) return staysMock.listConversations();
  const res = await api.get(`${BASE}/conversations`, {
    ...requestConfig,
    // Only the Stays vertical. The same account can also run Experiences
    // chats, and those must never appear in this workspace.
    params: { domain: "stays" },
  });
  return res.data?.data?.conversations || [];
}

/** Get or create the Stays thread for a reservation's linked customer. */
export async function getOrCreateStaysConversation({ recipientId, stayBookingId, propertyId }) {
  if (staysUsesMockData) {
    return staysMock.getOrCreateConversation({ recipientId, stayBookingId, propertyId });
  }
  const res = await api.post(
    `${BASE}/conversations`,
    {
      recipientId,
      stayBookingId,
      propertyId,
      type: "SUPPLIER_CUSTOMER",
      domain: "stays",
    },
    requestConfig,
  );
  return res.data?.data?.conversation;
}

export async function listStaysConversationMessages(conversationId, cursor, limit = 50) {
  if (staysUsesMockData) {
    return staysMock.listConversationMessages({ conversationId, cursor, limit });
  }
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  const res = await api.get(
    `${BASE}/conversations/${conversationId}/messages?${params.toString()}`,
    requestConfig,
  );
  return res.data?.data;
}

export async function sendStaysMessage(conversationId, content, attachment) {
  if (staysUsesMockData) {
    return staysMock.sendConversationMessage({ conversationId, content, attachment });
  }
  const body = { content };
  if (attachment?.url) {
    body.attachmentUrl = attachment.url;
    body.attachmentType = attachment.type || "image";
  }
  const res = await api.post(
    `${BASE}/conversations/${conversationId}/messages`,
    body,
    requestConfig,
  );
  return res.data?.data?.message;
}

export async function markStaysConversationRead(conversationId) {
  if (staysUsesMockData) return staysMock.markConversationRead(conversationId);
  const res = await api.patch(
    `${BASE}/conversations/${conversationId}/read`,
    {},
    requestConfig,
  );
  return res.data?.data;
}

export async function deleteStaysConversation(conversationId) {
  if (staysUsesMockData) return staysMock.deleteConversation(conversationId);
  const res = await api.delete(`${BASE}/conversations/${conversationId}`, requestConfig);
  return res.data?.data;
}

/** Images become data URLs locally; the live backend accepts a multipart upload. */
export async function uploadStaysChatImage(file) {
  if (staysUsesMockData) {
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    return { url, type: file.type?.startsWith("image/") ? "image" : "file" };
  }
  const form = new FormData();
  form.append("file", file);
  const res = await api.post(`${BASE}/chat/upload`, form, requestConfig);
  return res.data?.data;
}
