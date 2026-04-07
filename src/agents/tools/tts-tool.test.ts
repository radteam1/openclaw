import { beforeEach, describe, expect, it, vi } from "vitest";

async function loadSubject() {
  const mocks = {
    textToSpeech: vi.fn(),
    silentReplyToken: "QUIET_TOKEN",
  };

  vi.resetModules();
  vi.doMock("../../auto-reply/tokens.js", () => ({
    SILENT_REPLY_TOKEN: mocks.silentReplyToken,
  }));
  vi.doMock("../../tts/tts.js", () => ({
    textToSpeech: mocks.textToSpeech,
  }));

  const { createTtsTool } = await import("./tts-tool.js");
  return { createTtsTool, mocks };
}

describe("createTtsTool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses SILENT_REPLY_TOKEN in guidance text", async () => {
    const { createTtsTool } = await loadSubject();
    const tool = createTtsTool();

    expect(tool.description).toContain("QUIET_TOKEN");
    expect(tool.description).not.toContain("NO_REPLY");
  });

  it("stores audio delivery in details.media", async () => {
    const { createTtsTool, mocks } = await loadSubject();
    mocks.textToSpeech.mockResolvedValue({
      success: true,
      audioPath: "/tmp/reply.opus",
      provider: "test",
      voiceCompatible: true,
    });

    const tool = createTtsTool();
    const result = await tool.execute("call-1", { text: "hello" });

    expect(result).toMatchObject({
      content: [{ type: "text", text: "Generated audio reply." }],
      details: {
        audioPath: "/tmp/reply.opus",
        provider: "test",
        media: {
          mediaUrl: "/tmp/reply.opus",
          audioAsVoice: true,
        },
      },
    });
    expect(JSON.stringify(result.content)).not.toContain("MEDIA:");
  });

  it("forwards agentId to textToSpeech when present", async () => {
    const { createTtsTool, mocks } = await loadSubject();
    mocks.textToSpeech.mockResolvedValue({
      success: false,
      error: "not configured",
    });

    const tool = createTtsTool({ agentId: "assistant-voice" });
    await tool.execute("call-2", { text: "hello" });

    expect(mocks.textToSpeech).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "hello",
        agentId: "assistant-voice",
      }),
    );
  });
});
