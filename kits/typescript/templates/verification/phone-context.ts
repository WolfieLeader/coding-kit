import { dirname } from "node:path";

// Keep the caller's Playwright context type without requiring a runtime import.
const phone = {
  viewport: { width: 390, height: 844 },
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
  isMobile: true,
  hasTouch: true,
};

type PhoneOptions = typeof phone & { recordVideo?: { dir: string; size: typeof phone.viewport } };

export function openPhoneContext<T>(
  browser: { newContext: (options: PhoneOptions) => Promise<T> },
  recording = process.env["VERIFY_VIDEO_PATH"],
): Promise<T> {
  return browser.newContext({
    ...phone,
    ...(recording ? { recordVideo: { dir: dirname(recording), size: phone.viewport } } : {}),
  });
}

/** Close first to flush the video. Keep the original if saving the named artifact fails. */
export async function finishRecording(
  context: { close: () => Promise<void> },
  page: { video: () => { saveAs: (path: string) => Promise<void>; delete: () => Promise<void> } | null },
  recording = process.env["VERIFY_VIDEO_PATH"],
): Promise<void> {
  const video = page.video();
  await context.close();
  if (!recording) return;
  if (!video) throw new Error("Missing phone recording");
  await video.saveAs(recording);
  await video.delete();
}
