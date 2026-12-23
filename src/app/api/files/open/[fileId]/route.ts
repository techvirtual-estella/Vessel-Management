import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { can, type Permission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { createSignedFileUrl } from "@/lib/storage";

/**
 * Authorized entry point for viewing a private file:
 * checks the session and the module permission for the file, then redirects
 * to a short-lived signed URL (5 minutes).
 */
export async function GET(request: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { fileId } = await params;
  const file = await prisma.storedFile.findUnique({
    where: { id: fileId },
    select: {
      storageKey: true,
      originalName: true,
      mimeType: true,
      category: true,
      certificates: { select: { id: true }, take: 1 },
      ncrEvidence: { select: { id: true }, take: 1 },
    },
  });
  if (!file) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  // Module permission check: certificate files belong to the certificate vault,
  // NCR evidence belongs to audits. Unclassified files stay restricted.
  const required: Permission[] = [];
  if (file.certificates.length > 0 || file.category === "CERTIFICATE") {
    required.push("certificates.manage");
  }
  if (file.ncrEvidence.length > 0 || file.category === "NCR_EVIDENCE") {
    required.push("audits.manage");
  }
  const allowed =
    required.length > 0 ? required.some((permission) => can(user.role, permission)) : user.role === "SYSTEM_ADMIN";
  if (!allowed) {
    return NextResponse.json(
      { error: "You do not have permission to open this file." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Relative Location so the browser stays on the host/port it used to reach
  // the portal (works behind Docker port mapping and reverse proxies alike).
  const signed = createSignedFileUrl(file, 300);
  return new NextResponse(null, {
    status: 302,
    headers: { Location: signed, "Cache-Control": "no-store" },
  });
}
