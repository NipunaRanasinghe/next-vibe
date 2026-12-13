import type { LoggerMetadata } from "./types";

/**
 * Event-loop lag explained by hypervisor CPU steal: a hosting vendor problem
 * we raise with the vendor, so it stays a visible warning. Grouped per box
 * and UTC day (fingerprint-evidence.ts), the row's occurrences count the lag
 * windows and its metadata carries the latest evidence for a support ticket.
 */
export const HOST_CPU_STEAL_VENDOR_WARNING =
  "[EventLoop] Lag from host CPU steal on the hosting vendor's machine";

export const HOST_CPU_STEAL_VENDOR_PREFIX =
  "[EventLoop] Lag from host CPU steal on ";

export function isHostCpuStealVendorWarning(message: string): boolean {
  return (
    message === HOST_CPU_STEAL_VENDOR_WARNING ||
    message.startsWith(HOST_CPU_STEAL_VENDOR_PREFIX)
  );
}

/**
 * Enrich the stored host-CPU-steal warning message with the configured hosting
 * vendor, box label, and measured steal/lag evidence from metadata so each row
 * names the vendor and cause without changing the per-(vendor, box, dayUtc)
 * fingerprint.
 */
export function formatHostCpuStealWarningMessage(
  message: string,
  meta: LoggerMetadata | undefined,
): string {
  if (
    message !== HOST_CPU_STEAL_VENDOR_WARNING ||
    meta === null ||
    meta === undefined ||
    typeof meta !== "object" ||
    meta instanceof Error ||
    meta instanceof Date ||
    Array.isArray(meta)
  ) {
    return message;
  }
  const vendor =
    "vendor" in meta && typeof meta["vendor"] === "string"
      ? meta["vendor"].trim()
      : "";
  const box =
    "box" in meta && typeof meta["box"] === "string" ? meta["box"].trim() : "";
  const stealPct =
    "stallHostCpuStealPct" in meta &&
    typeof meta["stallHostCpuStealPct"] === "number"
      ? meta["stallHostCpuStealPct"]
      : "windowHostCpuStealPct" in meta &&
          typeof meta["windowHostCpuStealPct"] === "number"
        ? meta["windowHostCpuStealPct"]
        : undefined;
  const lagMs =
    "lagMs" in meta && typeof meta["lagMs"] === "number"
      ? meta["lagMs"]
      : undefined;

  const vendorLabel =
    vendor && vendor !== "unknown" ? vendor : "the hosting vendor's machine";
  const target = box ? `${vendorLabel} (${box})` : vendorLabel;
  const evidenceParts: string[] = [];
  if (stealPct !== undefined) {
    evidenceParts.push(`${String(Math.round(stealPct))}% steal`);
  }
  if (lagMs !== undefined) {
    evidenceParts.push(`${String(Math.round(lagMs))} ms lag`);
  }
  return evidenceParts.length > 0
    ? `${HOST_CPU_STEAL_VENDOR_PREFIX}${target}: ${evidenceParts.join(", ")}`
    : `${HOST_CPU_STEAL_VENDOR_PREFIX}${target}`;
}
