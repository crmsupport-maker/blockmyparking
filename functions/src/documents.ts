import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import {
  ALLOWED_UPLOAD_MIME,
  MAX_UPLOAD_BYTES,
  REGION,
  SLOT_TYPE_LABELS,
  currentYear,
  formatDate,
  formatDateTime,
  sanitizeFileName,
  type SlotType,
} from './config';
import { db, Timestamp } from './firebase';
import { RATNA_LOGO_BASE64 } from './brandLogo';
import { downloadFile, fileMetadata, fileStorageMode, presignDownload, presignUpload, saveFile, storageProviderForMode } from './blobStore';
import { assertSafeObjectKey } from './r2Storage';
import { assertFileSignature } from './fileSignatures';
import { defineCallable } from './https';
import { getActor, requestContext, requirePermission, type Actor } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { getGeneralSettings, getNotificationSettings } from './settings';
import {
  newVerificationId,
  verificationUrl,
  VERIFICATION_COLLECTION,
  type VerificationStatus,
} from './documentVerification';
import { buildNotification } from './notifications';
import {
  asRecord,
  decodeBase64,
  requireBoolean,
  requireEnum,
  requireId,
  requireString,
} from './validate';
import {
  badRequest,
  failedPrecondition,
  notFound,
  permissionDenied,
} from './errors';
import type {
  AllocationDoc,
  BasementDoc,
  BlockDoc,
  BookingDoc,
  DocumentDoc,
  ProjectDoc,
  SlotDoc,
  UserDoc,
} from './types';

// ─────────────────────────────────────────────────────────────────────────────
// PDF rendering
// ─────────────────────────────────────────────────────────────────────────────

const PDF = {
  ink: '#0F172A',
  slate: '#334155',
  body: '#475569',
  muted: '#64748B',
  faint: '#94A3B8',
  border: '#E2E8F0',
  paper: '#F8FAFC',
  brand: '#E11D48',
  brandSoft: '#FFE4E6',
  emerald: '#047857',
  emeraldSoft: '#D1FAE5',
  white: '#FFFFFF',
};

export interface LetterData {
  docRef: string;
  version: number;
  issuedAt: Date;
  approvalDate: Date;
  bookingRef: string;
  allocationRef: string;
  allocationDate: Date;
  customerName: string;
  customerCode: string;
  customerMobile: string;
  flatNumber: string;
  projectName: string;
  projectCode: string;
  blockName: string;
  basementName: string;
  parkingNumber: string;
  slotTypeLabel: string;
  floorOrZone: string;
  dimensions: string;
  orgName: string;
  signatoryName: string;
  signatoryTitle: string;
  /** Full name of the staff member who approved/allotted the bay. */
  allocatedByName: string;
  supportEmail: string;
  supportPhone: string;
  terms: string;
  generatedByName: string;
  originalApprovalDate?: Date;
  versionNote?: string;
  /** Public verification id + URL printed in the letter, plus the QR image. */
  verificationId: string;
  verificationUrl: string;
  qrPng: Buffer;
}

function renderAllotmentLetter(data: LetterData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 46, bottom: 86, left: 46, right: 46 },
      bufferPages: true,
      info: {
        Title: `Parking Allotment Letter — ${data.bookingRef}`,
        Author: data.orgName,
        Subject: data.docRef,
        Creator: 'Ratna Corp. - Residential Parking',
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const LEFT = 46;
    const CONTENT_W = doc.page.width - LEFT * 2;
    const PAGE_H = doc.page.height;
    const BOTTOM_LIMIT = PAGE_H - 96;

    // ── Header band ─────────────────────────────────────────────────────
    doc.roundedRect(LEFT, 40, CONTENT_W, 76, 12).fill(PDF.ink);
    const lx = LEFT + 16;
    const ly = 58;
    // Official Ratna Corp. mark on a white chip (original proportions).
    doc.roundedRect(lx, ly - 4, 44, 44, 8).fill(PDF.white);
    doc.image(Buffer.from(RATNA_LOGO_BASE64, 'base64'), lx + 4, ly, { fit: [36, 32] });
    doc.fillColor(PDF.white).font('Helvetica-Bold').fontSize(17).text('Ratna Corp.', lx + 52, 58);
    doc
      .fillColor('#7FB0DD')
      .font('Helvetica-Bold')
      .fontSize(6.2)
      .text('RESIDENTIAL PARKING', lx + 53, 80, { characterSpacing: 1.1 });
    doc
      .fillColor(PDF.white)
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text('PARKING ALLOTMENT LETTER', LEFT, 60, { width: CONTENT_W - 16, align: 'right', characterSpacing: 0.9 });
    doc
      .fillColor('#CBD5E1')
      .font('Courier')
      .fontSize(7.6)
      .text(data.docRef, LEFT, 77, { width: CONTENT_W - 16, align: 'right' });

    // ── Title row ───────────────────────────────────────────────────────
    let y = 136;
    doc.fillColor(PDF.muted).font('Helvetica-Bold').fontSize(7.5).text('OFFICIAL ALLOTMENT RECORD', LEFT, y, { characterSpacing: 1.2 });
    y += 14;
    doc.fillColor(PDF.ink).font('Helvetica-Bold').fontSize(23).text('Parking Allotment Letter', LEFT, y);
    y += 30;
    doc
      .fillColor(PDF.body)
      .font('Helvetica')
      .fontSize(9.5)
      .text(`${data.projectName}  ·  ${data.blockName}  ·  ${data.basementName}`, LEFT, y, { width: CONTENT_W - 150 });

    // Status pill (top right of the title area)
    const pillW = 104;
    const pillX = LEFT + CONTENT_W - pillW;
    const pillY = 146;
    const currentStatus = data.versionNote ? 'REISSUED' : 'ALLOTTED';
    doc.roundedRect(pillX, pillY, pillW, 22, 11).fill(PDF.emeraldSoft);
    doc
      .fillColor(PDF.emerald)
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(`●  ${currentStatus}`, pillX, pillY + 6.5, { width: pillW, align: 'center', characterSpacing: 0.6 });
    doc
      .fillColor(PDF.muted)
      .font('Helvetica')
      .fontSize(7.5)
      .text(`Issued ${formatDate(data.issuedAt)}`, pillX - 20, pillY + 28, { width: pillW + 20, align: 'right' });

    y += 26;

    // ── Allottee card ───────────────────────────────────────────────────
    const cardH = 58;
    doc.roundedRect(LEFT, y, CONTENT_W, cardH, 10).fill(PDF.paper).strokeColor(PDF.border).lineWidth(0.8).stroke();
    doc.fillColor(PDF.muted).font('Helvetica-Bold').fontSize(6.8).text('ALLOTTED TO', LEFT + 14, y + 10, { characterSpacing: 1 });
    doc.fillColor(PDF.ink).font('Helvetica-Bold').fontSize(12.5).text(data.customerName, LEFT + 14, y + 21, { width: 300, lineBreak: false, ellipsis: true });
    doc
      .fillColor(PDF.body)
      .font('Helvetica')
      .fontSize(8.2)
      .text(
        `Customer ID: ${data.customerCode}   ·   Flat / Unit: ${data.flatNumber}   ·   Mobile: ${data.customerMobile}`,
        LEFT + 14,
        y + 40,
        { width: CONTENT_W - 190, lineBreak: false, ellipsis: true },
      );
    doc.fillColor(PDF.muted).font('Helvetica-Bold').fontSize(6.8).text('PARKING NUMBER', LEFT + CONTENT_W - 150, y + 10, { width: 136, align: 'right', characterSpacing: 1 });
    doc.fillColor(PDF.brand).font('Helvetica-Bold').fontSize(19).text(data.parkingNumber, LEFT + CONTENT_W - 150, y + 22, { width: 136, align: 'right' });

    y += cardH + 18;

    // ── Allotment details table ─────────────────────────────────────────
    doc.fillColor(PDF.ink).font('Helvetica-Bold').fontSize(10).text('Allotment details', LEFT, y);
    y += 16;
    const cols = [74, 178, 82, 169]; // sum = 503 (A4 content width)
    const rows: [string, string, string, string][] = [
      ['Project', `${data.projectName} (${data.projectCode})`, 'Booking reference', data.bookingRef],
      ['Block / Tower', data.blockName, 'Allocation reference', data.allocationRef],
      ['Basement', data.basementName, 'Approval date', formatDate(data.approvalDate)],
      ['Parking number', data.parkingNumber, 'Document reference', data.docRef],
      ['Slot type', data.slotTypeLabel, 'Zone / floor', data.floorOrZone],
      ['Dimensions', data.dimensions || 'Not specified', 'Flat / Unit', data.flatNumber],
      ['Allotted by', data.allocatedByName, 'Allocation date', formatDate(data.allocationDate)],
    ];
    const rowH = 27;
    const tableTop = y;
    const tableH = rowH * rows.length;
    doc.roundedRect(LEFT, tableTop, CONTENT_W, tableH, 8).fill(PDF.white).strokeColor(PDF.border).lineWidth(0.8).stroke();
    rows.forEach((row, rowIndex) => {
      const ry = tableTop + rowIndex * rowH;
      if (rowIndex > 0) {
        doc.moveTo(LEFT, ry).lineTo(LEFT + CONTENT_W, ry).lineWidth(0.6).strokeColor(PDF.border).stroke();
      }
      // Label backgrounds
      doc.save();
      doc.rect(LEFT + 0.4, ry + (rowIndex === 0 ? 0.4 : 0), cols[0], rowH - (rowIndex === 0 ? 0.4 : 0)).fill(PDF.paper);
      const x3 = LEFT + cols[0] + cols[1];
      doc.rect(x3, ry + (rowIndex === 0 ? 0.4 : 0), cols[2], rowH - (rowIndex === 0 ? 0.4 : 0)).fill(PDF.paper);
      doc.restore();
      if (rowIndex > 0) {
        doc.moveTo(LEFT, ry).lineTo(LEFT + CONTENT_W, ry).lineWidth(0.6).strokeColor(PDF.border).stroke();
      }
      const tx1 = LEFT + 8;
      const tx2 = LEFT + cols[0] + 8;
      const tx3 = x3 + 8;
      const tx4 = x3 + cols[2] + 8;
      doc.fillColor(PDF.muted).font('Helvetica-Bold').fontSize(6.6).text(row[0].toUpperCase(), tx1, ry + 10, { width: cols[0] - 12, characterSpacing: 0.5, lineBreak: false, ellipsis: true });
      const isParking = row[0] === 'Parking number';
      const valueIsLong = row[3].length > 26;
      doc
        .fillColor(isParking ? PDF.brand : PDF.ink)
        .font(isParking ? 'Helvetica-Bold' : valueIsLong ? 'Courier' : 'Helvetica-Bold')
        .fontSize(isParking ? 11 : valueIsLong ? 7.8 : 9)
        .text(row[1], tx2, ry + (isParking ? 8 : 9.2), { width: cols[1] - 12, lineBreak: false, ellipsis: true });
      doc.fillColor(PDF.muted).font('Helvetica-Bold').fontSize(6.6).text(row[2].toUpperCase(), tx3, ry + 10, { width: cols[2] - 12, characterSpacing: 0.5, lineBreak: false, ellipsis: true });
      doc
        .fillColor(PDF.ink)
        .font(valueIsLong ? 'Courier' : 'Helvetica-Bold')
        .fontSize(valueIsLong ? 7.8 : 9)
        .text(row[3], tx4, ry + 9.2, { width: cols[3] - 12, lineBreak: false, ellipsis: true });
      // restore text for next row labels (fill white on paper)
      void tx3;
    });
    // Re-draw labels in proper colour (they were drawn before label backgrounds for later rows in some cases)
    y = tableTop + tableH + 20;

    // ── Body copy ───────────────────────────────────────────────────────
    const ensureSpace = (needed: number) => {
      if (y + needed > BOTTOM_LIMIT) {
        doc.addPage();
        y = 56;
      }
    };

    const paragraph = (text: string, opts: { font?: string; size?: number; color?: string; gap?: number; width?: number; x?: number } = {}) => {
      const { font = 'Helvetica', size = 9.6, color = PDF.body, gap = 8, width = CONTENT_W, x = LEFT } = opts;
      doc.font(font).fontSize(size).fillColor(color);
      const h = doc.heightOfString(text, { width, lineGap: 2.4 });
      ensureSpace(h + gap);
      doc.text(text, x, y, { width, lineGap: 2.4, align: 'left' });
      y += h + gap;
    };

    paragraph(`Dear ${data.customerName},`, { font: 'Helvetica-Bold', size: 10.2, color: PDF.ink, gap: 6 });
    paragraph(
      `We are pleased to confirm the allotment of parking space ${data.parkingNumber} (${data.slotTypeLabel}) in ${data.basementName}, ${data.blockName}, ${data.projectName}, to the allottee of Flat / Unit ${data.flatNumber}, against booking request ${data.bookingRef}. The allotment was approved on ${formatDate(data.approvalDate)} and is recorded under allocation reference ${data.allocationRef}.`,
    );
    paragraph(
      `This allotment entitles the allottee to exclusive use of the parking space mentioned above, subject to the terms and conditions set out below and the parking rules of the project. Please retain this letter and quote document reference ${data.docRef} in any communication with the society office regarding this allotment.`,
    );

    if (data.versionNote) {
      ensureSpace(40);
      doc.roundedRect(LEFT, y, CONTENT_W, 30, 8).fill('#FFFBEB').strokeColor('#FDE68A').lineWidth(0.8).stroke();
      doc.fillColor('#92400E').font('Helvetica-Bold').fontSize(7).text('REISSUE NOTE', LEFT + 12, y + 7, { characterSpacing: 0.8 });
      doc.fillColor('#92400E').font('Helvetica').fontSize(8.4).text(data.versionNote, LEFT + 12, y + 16, { width: CONTENT_W - 24, lineBreak: false, ellipsis: true });
      y += 42;
    }

    // ── Terms & conditions ──────────────────────────────────────────────
    ensureSpace(70);
    doc.fillColor(PDF.ink).font('Helvetica-Bold').fontSize(10).text('Terms and conditions', LEFT, y);
    y += 17;
    const terms = data.terms.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const item of terms) {
      paragraph(item, { size: 8.6, color: PDF.body, gap: 5 });
    }

    y += 6;

    // ── Signature block ─────────────────────────────────────────────────
    ensureSpace(150);
    doc
      .fillColor(PDF.muted)
      .font('Helvetica')
      .fontSize(8.6)
      .text(`For and on behalf of ${data.orgName}`, LEFT, y);
    // signature line
    doc.moveTo(LEFT, y + 48).lineTo(LEFT + 190, y + 48).lineWidth(1).strokeColor(PDF.ink).stroke();
    doc.fillColor(PDF.ink).font('Helvetica-Bold').fontSize(10.5).text(data.signatoryName, LEFT, y + 55);
    doc.fillColor(PDF.body).font('Helvetica').fontSize(8.6).text(data.signatoryTitle, LEFT, y + 69);
    doc.fillColor(PDF.muted).font('Helvetica').fontSize(8.2).text(data.orgName, LEFT, y + 81);

    // Digital verification box with QR code (verification is server-side:
    // the QR only carries the public URL, never trusted document data).
    const boxX = LEFT + CONTENT_W - 245;
    const boxY = y - 4;
    const boxW = 245;
    const boxH = 148;
    doc.roundedRect(boxX, boxY, boxW, boxH, 10).fill(PDF.paper).strokeColor(PDF.border).lineWidth(0.8).stroke();
    doc.fillColor(PDF.emerald).font('Helvetica-Bold').fontSize(7).text('DIGITALLY GENERATED DOCUMENT', boxX + 14, boxY + 12, { characterSpacing: 0.7 });
    doc.fillColor(PDF.ink).font('Courier-Bold').fontSize(8.2).text(data.docRef, boxX + 14, boxY + 25, { width: boxW - 28 });
    doc.fillColor(PDF.muted).font('Courier').fontSize(7.4).text(`Version ${data.version}  ·  ${formatDateTime(data.issuedAt)}`, boxX + 14, boxY + 39, { width: boxW - 28 });
    doc.image(data.qrPng, boxX + 14, boxY + 54, { width: 72, height: 72 });
    doc
      .fillColor(PDF.ink)
      .font('Helvetica-Bold')
      .fontSize(7.2)
      .text('SCAN TO VERIFY', boxX + 96, boxY + 56, { width: boxW - 110, characterSpacing: 0.6 });
    doc
      .fillColor(PDF.body)
      .font('Helvetica')
      .fontSize(7.2)
      .text(data.verificationUrl, boxX + 96, boxY + 68, { width: boxW - 110, lineGap: 1.2 });
    doc
      .fillColor(PDF.muted)
      .font('Courier')
      .fontSize(6.6)
      .text(data.verificationId, boxX + 96, boxY + 88, { width: boxW - 110 });
    doc
      .fillColor(PDF.body)
      .font('Helvetica')
      .fontSize(7.2)
      .text(
        `Generated by ${data.generatedByName}. Verification is checked against BMP’s records; contact ${data.supportEmail}${data.supportPhone ? ` · ${data.supportPhone}` : ''} for help.`,
        boxX + 14,
        boxY + 132,
        { width: boxW - 28, lineGap: 1.2, lineBreak: false, ellipsis: true },
      );

    // ── Footers (all pages) ─────────────────────────────────────────────
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      const footerY = PAGE_H - 52;
      doc.moveTo(LEFT, footerY - 8).lineTo(LEFT + CONTENT_W, footerY - 8).lineWidth(0.6).strokeColor(PDF.border).stroke();
      doc
        .fillColor(PDF.muted)
        .font('Helvetica')
        .fontSize(7.4)
        .text(`${data.orgName}  ·  Parking Allotment Letter  ·  ${data.bookingRef}`, LEFT, footerY, { width: CONTENT_W - 150, lineBreak: false });
      doc
        .fillColor(PDF.muted)
        .font('Helvetica')
        .fontSize(7.4)
        .text(`Page ${i + 1} of ${range.count}  ·  ${data.docRef}`, LEFT, footerY, { width: CONTENT_W, align: 'right', lineBreak: false });
      if (i > 0) {
        doc
          .fillColor(PDF.faint)
          .font('Helvetica-Bold')
          .fontSize(7)
          .text(`BMP  ·  PARKING ALLOTMENT LETTER  ·  ${data.docRef}`, LEFT, 26, { width: CONTENT_W, align: 'right', characterSpacing: 0.6, lineBreak: false });
      }
    }

    doc.end();
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// generateLetterForBooking (internal + callable wrapper)
// ─────────────────────────────────────────────────────────────────────────────

export interface GeneratedLetter {
  documentId: string;
  docRef: string;
  version: number;
  fileName: string;
}

function toDate(value: unknown): Date {
  if (!value) return new Date();
  if (value instanceof Date) return value;
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') return (value as { toDate: () => Date }).toDate();
  return new Date(value as string | number);
}

export async function generateLetterForBooking(
  bookingId: string,
  actor: Actor | 'system',
  options: { reissueNote?: string } = {},
): Promise<GeneratedLetter> {
  const bookingRefDoc = db.collection('bookings').doc(bookingId);
  const bookingSnap = await bookingRefDoc.get();
  if (!bookingSnap.exists) throw notFound('Booking not found.');
  const booking = bookingSnap.data() as BookingDoc;
  if (!['approved', 'allocated', 'occupied'].includes(booking.status)) {
    throw failedPrecondition(
      `An allotment letter can only be generated for an approved booking (current status: ${booking.status}).`,
    );
  }
  if (!booking.allocationId) throw failedPrecondition('This booking has no allocation record.');

  const [allocationSnap, slotSnap, projectSnap, blockSnap, basementSnap, general, notifySettings] = await Promise.all([
    db.collection('allocations').doc(booking.allocationId).get(),
    db.collection('parkingSlots').doc(booking.slotId).get(),
    db.collection('projects').doc(booking.projectId).get(),
    db.collection('blocks').doc(booking.blockId).get(),
    db.collection('basements').doc(booking.basementId).get(),
    getGeneralSettings(),
    getNotificationSettings(),
  ]);

  const allocation = allocationSnap.data() as AllocationDoc | undefined;
  const slot = slotSnap.data() as SlotDoc | undefined;
  const project = projectSnap.data() as ProjectDoc | undefined;
  const block = blockSnap.data() as BlockDoc | undefined;
  const basement = basementSnap.data() as BasementDoc | undefined;
  if (!allocation || !slot || !project || !block || !basement) {
    throw failedPrecondition('The allocation, slot or project records required for this letter are incomplete.');
  }

  // Reserve a monotonic version + document sequence atomically.
  const versionCounterRef = db.collection('counters').doc(`docVersion_${bookingId}`);
  const docSeqRef = db.collection('counters').doc('documentRef');
  const { version, seq, previousDocumentId } = await db.runTransaction(async (tx) => {
    const [vSnap, sSnap] = await Promise.all([tx.get(versionCounterRef), tx.get(docSeqRef)]);
    const nextVersion = ((vSnap.exists ? (vSnap.data()?.seq as number) : 0) || 0) + 1;
    const nextSeq = ((sSnap.exists ? (sSnap.data()?.seq as number) : 0) || 0) + 1;
    tx.set(versionCounterRef, { seq: nextVersion, updatedAt: Timestamp.now() }, { merge: true });
    tx.set(docSeqRef, { seq: nextSeq, updatedAt: Timestamp.now() }, { merge: true });
    return { version: nextVersion, seq: nextSeq, previousDocumentId: booking.documentId ?? null };
  });

  const now = Timestamp.now();
  const issuedAt = toDate(now);
  const docRef = `${general.letterPrefix}/${project.code}/${issuedAt.getUTCFullYear()}/${String(seq).padStart(5, '0')}/V${version}`;
  const fileName = `BMP-Allotment-Letter-${booking.bookingRef}-v${version}.pdf`;
  const isReissue = version > 1 || Boolean(previousDocumentId);
  const versionNote = isReissue
    ? options.reissueNote ||
      `This is version ${version} of the allotment letter and supersedes all earlier versions for booking ${booking.bookingRef}.`
    : undefined;

  // Public verification: a high-entropy id is generated here and the QR
  // carries only its URL. The metadata is written server-side below.
  const verificationId = newVerificationId();
  const verificationLink = verificationUrl(verificationId);
  const qrPng = await QRCode.toBuffer(verificationLink, { type: 'png', margin: 1, width: 192, errorCorrectionLevel: 'M' });

  const letter: LetterData = {
    docRef,
    version,
    issuedAt,
    approvalDate: toDate(booking.approvedAt ?? booking.createdAt),
    bookingRef: booking.bookingRef,
    allocationRef: allocation.allocationRef,
    allocationDate: toDate(allocation.allocatedAt),
    customerName: booking.customerName,
    customerCode: booking.customerCode || '—',
    customerMobile: booking.customerMobile || '—',
    flatNumber: booking.flatNumber,
    projectName: project.name,
    projectCode: project.code,
    blockName: block.name,
    basementName: basement.name,
    parkingNumber: booking.parkingNumber,
    slotTypeLabel: SLOT_TYPE_LABELS[booking.slotType as SlotType] ?? 'Standard Car',
    floorOrZone: booking.floorOrZone || 'Zone A',
    dimensions: booking.dimensions || '',
    orgName: general.orgName,
    signatoryName: general.signatoryName,
    signatoryTitle: general.signatoryTitle,
    allocatedByName: allocation.allocatedByName || booking.approvedByName || 'Ratna Corp. Parking Office',
    supportEmail: general.supportEmail,
    supportPhone: general.supportPhone,
    terms: general.termsAndConditions,
    generatedByName: actor === 'system' ? 'BMP Automation' : actor.name,
    versionNote,
    verificationId,
    verificationUrl: verificationLink,
    qrPng,
  };

  const pdfBuffer = await renderAllotmentLetter(letter);
  const storagePath = `documents/${booking.userId}/${bookingId}/allotment-letter-v${version}-${now.toMillis()}.pdf`;
  await saveFile(storagePath, pdfBuffer, {
    contentType: 'application/pdf',
    metadata: { bookingId, docRef, version: String(version) },
  });

  const docId = db.collection('documents').doc().id;
  const documentDoc: DocumentDoc = {
    id: docId,
    docRef,
    type: 'allotment_letter',
    userId: booking.userId,
    bookingId,
    allocationId: booking.allocationId,
    projectId: booking.projectId,
    projectName: booking.projectName,
    slotId: booking.slotId,
    parkingNumber: booking.parkingNumber,
    version,
    status: 'active',
    fileName,
    mimeType: 'application/pdf',
    size: pdfBuffer.length,
    storagePath,
    storageProvider: storageProviderForMode(),
    uploadStatus: 'completed',
    generatedAt: now,
    generatedBy: actor === 'system' ? 'system' : actor.uid,
    generatedByName: actor === 'system' ? 'BMP Automation' : actor.name,
    verificationId,
    createdAt: now,
  };

  const auditRef = newAuditRef();
  const auditActor = actor === 'system' ? { uid: 'system', name: 'BMP Automation', role: 'system' as const } : actor;
  const notification = buildNotification(
    {
      userId: booking.userId,
      type: 'letter_ready',
      title: isReissue ? 'Updated allotment letter ready' : 'Allotment letter ready',
      message: `Your parking allotment letter (${docRef}) for parking ${booking.parkingNumber} at ${project.name} is ready to download.`,
      bookingId,
      documentId: docId,
      slotId: booking.slotId,
      parkingNumber: booking.parkingNumber,
      emailTo: notifySettings.notifyOnLetter ? booking.customerEmail : null,
      email: notifySettings.notifyOnLetter
        ? {
            subject: `${isReissue ? 'Updated ' : ''}Allotment letter for parking ${booking.parkingNumber} — ${docRef}`,
            heading: isReissue ? 'Your updated allotment letter is ready' : 'Your parking allotment letter is ready',
            lines: [
              `Dear ${booking.customerName},`,
              `Your parking allotment letter for parking ${booking.parkingNumber} at ${project.name} (${block.name} · ${basement.name}) has been generated.`,
              `Document reference: ${docRef}\nBooking reference: ${booking.bookingRef}`,
              'Sign in to your BMP portal to view and download the letter. Customers can download only their own active documents.',
            ],
            ctaLabel: 'View allotment letter',
            ctaPath: '/portal/documents',
          }
        : null,
    },
    now,
  );
  const { id: notificationId, ...notificationData } = notification;

  await db.runTransaction(async (tx) => {
    const prevDocRef = previousDocumentId ? db.collection('documents').doc(previousDocumentId) : null;
    const [bSnap, sSnap, aSnap, prevSnap] = await Promise.all([
      tx.get(bookingRefDoc),
      tx.get(db.collection('parkingSlots').doc(booking.slotId)),
      tx.get(db.collection('allocations').doc(booking.allocationId as string)),
      prevDocRef ? tx.get(prevDocRef) : Promise.resolve(null),
    ]);
    if (!bSnap.exists) throw notFound('Booking not found.');
    const freshBooking = bSnap.data() as BookingDoc;
    if (!['approved', 'allocated', 'occupied'].includes(freshBooking.status)) {
      throw failedPrecondition(`The booking status changed to "${freshBooking.status}" while the letter was being generated.`);
    }
    const freshSlot = sSnap.data() as SlotDoc | undefined;
    if (!freshSlot || freshSlot.activeBookingId !== bookingId || freshSlot.allocatedTo !== booking.userId) {
      throw failedPrecondition('The parking allocation changed while the letter was being generated. Please regenerate the letter.');
    }

    const commitAt = Timestamp.now();
    if (prevDocRef && prevSnap?.exists) {
      tx.set(prevDocRef, { status: 'superseded', supersededAt: commitAt, supersededBy: docId }, { merge: true });
      // Older letters stop verifying as valid as soon as a new version exists.
      const prevVerificationId = (prevSnap.data() as DocumentDoc).verificationId;
      if (prevVerificationId) {
        tx.set(
          db.collection(VERIFICATION_COLLECTION).doc(prevVerificationId),
          { status: 'superseded' satisfies VerificationStatus, supersededAt: commitAt, supersededByDocumentId: docId },
          { merge: true },
        );
      }
    }
    tx.set(db.collection('documents').doc(docId), documentDoc);
    tx.set(db.collection(VERIFICATION_COLLECTION).doc(verificationId), {
      id: verificationId,
      documentId: docId,
      docRef,
      bookingId,
      allocationId: booking.allocationId,
      projectId: booking.projectId,
      projectName: project.name,
      parkingNumber: booking.parkingNumber,
      version,
      status: 'valid' satisfies VerificationStatus,
      issuedAt: now,
      expiresAt: null,
      createdAt: now,
    });
    tx.set(
      bookingRefDoc,
      {
        status: freshBooking.status === 'approved' ? 'allocated' : freshBooking.status,
        documentId: docId,
        documentRef: docRef,
        updatedAt: commitAt,
        timeline: [
          ...(freshBooking.timeline ?? []),
          {
            type: 'letter_issued',
            label: isReissue ? `Allotment letter reissued (v${version})` : 'Allotment letter issued',
            note: docRef,
            at: commitAt,
            byUid: auditActor.uid,
            byName: auditActor.name,
            byRole: auditActor.role,
          },
        ],
      },
      { merge: true },
    );
    if (aSnap.exists) {
      tx.set(aSnap.ref, { documentId: docId, updatedAt: commitAt }, { merge: true });
    }
    tx.set(db.collection('notifications').doc(notificationId), notificationData);
    tx.set(
      auditRef,
      buildAuditEntry({
        actor: auditActor,
        action: isReissue ? 'document.reissued' : 'document.generated',
        entityType: 'document',
        entityId: docId,
        projectId: booking.projectId,
        summary: `Generated allotment letter ${docRef} for ${booking.bookingRef} (parking ${booking.parkingNumber}, ${booking.customerName})`,
        metadata: { bookingId, bookingRef: booking.bookingRef, docRef, version, size: pdfBuffer.length, storagePath },
      }),
    );
  });

  return { documentId: docId, docRef, version, fileName };
}

/** Manual generation / regeneration from the admin CRM. */
export const generateAllotmentLetter = defineCallable<
  { bookingId: string; note?: string },
  GeneratedLetter & { message: string }
>({ region: REGION, timeoutSeconds: 120, memory: '512MiB' }, async (request) => {
  const actor = await requirePermission(request, 'documents.generate');
  const payload = asRecord(request.data);
  const bookingId = requireId(payload.bookingId, 'Booking id');
  const note = typeof payload.note === 'string' ? payload.note.trim().slice(0, 240) : '';
  try {
    const result = await generateLetterForBooking(bookingId, actor, { reissueNote: note || undefined });
    return { ...result, message: `Allotment letter ${result.docRef} generated successfully.` };
  } catch (error) {
    const bookingSnap = await db.collection('bookings').doc(bookingId).get();
    const projectId = bookingSnap.exists ? (bookingSnap.data()?.projectId as string | undefined) : undefined;
    await newAuditRef()
      .set(
        buildAuditEntry({
          actor,
          action: 'document.generation_failed',
          entityType: 'booking',
          entityId: bookingId,
          projectId: projectId ?? undefined,
          summary: `Allotment letter generation failed for booking ${bookingId}`,
          metadata: { error: error instanceof Error ? error.message : String(error), requestContext: requestContext(request) },
        }),
      )
      .catch(() => undefined);
    throw error;
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// getDocumentDownload — the ONLY way documents leave private storage
// ─────────────────────────────────────────────────────────────────────────────

export interface DocumentDownload {
  documentId: string;
  docRef: string;
  fileName: string;
  mimeType: string;
  size: number;
  base64: string;
}

/**
 * Loads a document and enforces the same ownership rules for every download
 * path: Viewers only their own active documents, staff any document.
 */
async function loadAuthorizedDocument(actor: Actor, documentId: string): Promise<DocumentDoc> {
  const snap = await db.collection('documents').doc(documentId).get();
  if (!snap.exists) throw notFound('Document not found.');
  const document = snap.data() as DocumentDoc;
  if (actor.role === 'viewer') {
    if (document.userId !== actor.uid) throw notFound('Document not found.');
    if (document.status !== 'active') {
      throw failedPrecondition(
        'This document has been revoked or replaced and is no longer available for download. Please contact the society office for assistance.',
      );
    }
  }
  // Editors are operational uploaders, not document administrators: they may
  // only download files they uploaded themselves. Admins and Developers keep
  // full access for legitimate administrative workflows.
  if (actor.role === 'editor' && document.generatedBy !== actor.uid) {
    throw permissionDenied('Editors can only download documents they uploaded. Please ask an Admin for access.');
  }
  return document;
}

export const getDocumentDownload = defineCallable<{ documentId: string }, DocumentDownload>(
  { region: REGION, timeoutSeconds: 60 },
  async (request) => {
    const actor = await getActor(request);
    const payload = asRecord(request.data);
    const documentId = requireId(payload.documentId, 'Document id');
    const document = await loadAuthorizedDocument(actor, documentId);

    try {
      const buffer = await downloadFile(document.storagePath, document.storageProvider);
      return {
        documentId,
        docRef: document.docRef,
        fileName: document.fileName,
        mimeType: document.mimeType,
        size: buffer.length,
        base64: buffer.toString('base64'),
      };
    } catch (error) {
      console.error('[bmp] document file missing from storage', { documentId, path: document.storagePath, error });
      throw notFound('The document file could not be located. Please ask an administrator to regenerate it.');
    }
  },
);

/** Short-lived direct download URL for the same authorized document (R2 only). */
export const getDocumentDownloadUrl = defineCallable<
  { documentId: string },
  { url: string; expiresInSeconds: number }
>({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const actor = await getActor(request);
  const payload = asRecord(request.data);
  const documentId = requireId(payload.documentId, 'Document id');
  const document = await loadAuthorizedDocument(actor, documentId);
  if (document.storageProvider && document.storageProvider !== 'cloudflare-r2') {
    throw failedPrecondition('This document is not stored in Cloudflare R2. Use the standard document download.');
  }
  if (fileStorageMode() !== 'r2') {
    throw failedPrecondition('Signed download links are not enabled. Use the standard document download.');
  }
  const url = await presignDownload(document.storagePath, 300);
  return { url, expiresInSeconds: 300 };
});

// ─────────────────────────────────────────────────────────────────────────────
// uploadCustomerDocument — staff upload (e.g. KYC, possession letter)
// ─────────────────────────────────────────────────────────────────────────────

export const uploadCustomerDocument = defineCallable<
  { userId: string; label: string; fileName: string; contentType: string; base64: string },
  { documentId: string; docRef: string; message: string }
>({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const actor = await requirePermission(request, 'documents.upload');
  if (actor.role === 'editor') {
    const { getPermissionSettings } = await import('./settings.js');
    const perms = await getPermissionSettings();
    if (!perms.editorCanUploadDocuments) {
      throw badRequest('Document uploads have been disabled for Editor accounts by the Developer.');
    }
  }
  const payload = asRecord(request.data);
  const userId = requireId(payload.userId, 'Customer');
  const label = requireString(payload.label, 'Document label', { min: 2, max: 80 });
  const rawFileName = requireString(payload.fileName, 'File name', { min: 1, max: 120 });
  const fileName = rawFileName.replace(/[\\/]/g, '_');
  const contentType = requireEnum(payload.contentType, 'File type', ALLOWED_UPLOAD_MIME);
  if (typeof payload.base64 !== 'string' || payload.base64.length === 0) throw badRequest('Please choose a file to upload.');
  if (payload.base64.length > Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 1024) {
    throw badRequest('The file must be 3 MB or smaller.');
  }
  const buffer = decodeBase64(payload.base64, 'File');
  if (buffer.length === 0) throw badRequest('The uploaded file is empty.');
  if (buffer.length > MAX_UPLOAD_BYTES) throw badRequest('The file must be 3 MB or smaller.');
  assertFileSignature(buffer, contentType, 'document');

  const userSnap = await db.collection('users').doc(userId).get();
  if (!userSnap.exists) throw notFound('Customer not found.');
  const customer = userSnap.data() as UserDoc;
  if (customer.role !== 'viewer') throw failedPrecondition('Documents can only be attached to customer accounts.');

  const seq = await db.runTransaction(async (tx) => {
    const counterRef = db.collection('counters').doc('customerDocumentRef');
    const snap = await tx.get(counterRef);
    const next = ((snap.exists ? (snap.data()?.seq as number) : 0) || 0) + 1;
    tx.set(counterRef, { seq: next, updatedAt: Timestamp.now() }, { merge: true });
    return next;
  });

  const now = Timestamp.now();
  const docId = db.collection('documents').doc().id;
  const docRef = `BMP/DOC/${currentYear()}/${String(seq).padStart(5, '0')}`;
  const safeName = sanitizeFileName(fileName) || `document-${docId.slice(0, 6)}`;
  const storagePath = `customerDocuments/${userId}/${docId}-${safeName}`;
  await saveFile(storagePath, buffer, {
    contentType,
    metadata: { userId, docRef },
  });

  const documentDoc: DocumentDoc = {
    id: docId,
    docRef,
    type: 'customer_document',
    label,
    userId,
    bookingId: null,
    version: 1,
    status: 'active',
    fileName,
    mimeType: contentType,
    size: buffer.length,
    storagePath,
    storageProvider: storageProviderForMode(),
    uploadStatus: 'completed',
    generatedAt: now,
    generatedBy: actor.uid,
    generatedByName: actor.name,
    createdAt: now,
  };

  const notifySettings = await getNotificationSettings();
  const notification = buildNotification(
    {
      userId,
      type: 'document_shared',
      title: 'New document shared with you',
      message: `${label} (${docRef}) has been uploaded to your document vault by the society office.`,
      documentId: docId,
      emailTo: notifySettings.notifyOnLetter ? customer.email : null,
      email: notifySettings.notifyOnLetter
        ? {
            subject: `New document shared: ${label}`,
            heading: 'A new document has been shared with you',
            lines: [
              `Dear ${customer.fullName},`,
              `${label} (document reference ${docRef}) has been uploaded to your BMP document vault by ${actor.name}.`,
              'Sign in to your portal to view and download it.',
            ],
            ctaLabel: 'Open document vault',
            ctaPath: '/portal/documents',
          }
        : null,
    },
    now,
  );
  const { id: notificationId, ...notificationData } = notification;

  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(db.collection('documents').doc(docId), documentDoc);
  batch.set(db.collection('notifications').doc(notificationId), notificationData);
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'document.uploaded',
      entityType: 'document',
      entityId: docId,
      projectId: customer.projectId ?? undefined,
      summary: `Uploaded "${label}" (${docRef}) for ${customer.fullName}`,
      metadata: { userId, label, fileName, contentType, size: buffer.length },
      request: requestContext(request),
    }),
  );
  await batch.commit();

  return { documentId: docId, docRef, message: `"${label}" uploaded for ${customer.fullName}.` };
});

// ─────────────────────────────────────────────────────────────────────────────
// Direct (presigned) customer document upload - Cloudflare R2
// ─────────────────────────────────────────────────────────────────────────────

/** Mirrors uploadCustomerDocument's Editor toggle check. */
async function requireDocumentUploadAccess(actor: Actor): Promise<void> {
  if (actor.role !== 'editor') return;
  const { getPermissionSettings } = await import('./settings.js');
  const perms = await getPermissionSettings();
  if (!perms.editorCanUploadDocuments) {
    throw badRequest('Document uploads have been disabled for Editor accounts by the Developer.');
  }
}

/**
 * Step 1 of a direct upload: authorize the staff member, validate the request
 * and return a short-lived presigned PUT URL. The object key is generated
 * server-side - the browser never chooses where the file lands.
 */
export const createCustomerDocumentUpload = defineCallable<
  { userId: string; label: string; fileName: string; contentType: string; size: number },
  { uploadUrl: string; objectKey: string; expiresInSeconds: number }
>({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const actor = await requirePermission(request, 'documents.upload');
  await requireDocumentUploadAccess(actor);
  const payload = asRecord(request.data);
  const userId = requireId(payload.userId, 'Customer');
  const label = requireString(payload.label, 'Document label', { min: 2, max: 80 });
  const fileName = requireString(payload.fileName, 'File name', { min: 1, max: 120 }).replace(/[\\/]/g, '_');
  const contentType = requireEnum(payload.contentType, 'File type', ALLOWED_UPLOAD_MIME);
  const size = payload.size;
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) throw badRequest('The selected file is empty.');
  if (size > MAX_UPLOAD_BYTES) throw badRequest('The file must be 3 MB or smaller.');
  if (fileStorageMode() !== 'r2') {
    throw failedPrecondition('Direct uploads are not enabled. Please use the standard document upload.');
  }

  const userSnap = await db.collection('users').doc(userId).get();
  if (!userSnap.exists) throw notFound('Customer not found.');
  const customer = userSnap.data() as UserDoc;
  if (customer.role !== 'viewer') throw failedPrecondition('Documents can only be attached to customer accounts.');

  const docId = db.collection('documents').doc().id;
  const safeName = sanitizeFileName(fileName) || `document-${docId.slice(0, 6)}`;
  const objectKey = assertSafeObjectKey(`customerDocuments/${userId}/${docId}-${safeName}`);
  const uploadUrl = await presignUpload(objectKey, contentType, 600);

  await newAuditRef()
    .set(
      buildAuditEntry({
        actor,
        action: 'document.upload_url_created',
        entityType: 'document',
        entityId: docId,
        projectId: customer.projectId ?? undefined,
        summary: `Authorised direct upload of "${label}" for ${customer.fullName}`,
        metadata: { userId, label, contentType, size, objectKey, provider: 'cloudflare-r2' },
        request: requestContext(request),
      }),
    )
    .catch(() => undefined);

  return { uploadUrl, objectKey, expiresInSeconds: 600 };
});

/**
 * Step 2: after the browser PUTs the file, verify the object really exists in
 * R2, validate its real metadata, then create the Firestore document record.
 * The client cannot claim a size/content type - they are read from storage.
 */
export const finalizeCustomerDocumentUpload = defineCallable<
  { userId: string; objectKey: string; label: string; fileName: string },
  { documentId: string; docRef: string; message: string }
>({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const actor = await requirePermission(request, 'documents.upload');
  await requireDocumentUploadAccess(actor);
  const payload = asRecord(request.data);
  const userId = requireId(payload.userId, 'Customer');
  const label = requireString(payload.label, 'Document label', { min: 2, max: 80 });
  const fileName = requireString(payload.fileName, 'File name', { min: 1, max: 120 }).replace(/[\\/]/g, '_');
  const objectKey = assertSafeObjectKey(requireString(payload.objectKey, 'Object key', { min: 1, max: 512 }));
  if (!objectKey.startsWith(`customerDocuments/${userId}/`)) {
    throw badRequest('The uploaded file does not belong to this customer.');
  }
  if (fileStorageMode() !== 'r2') {
    throw failedPrecondition('Direct uploads are not enabled. Please use the standard document upload.');
  }

  const userSnap = await db.collection('users').doc(userId).get();
  if (!userSnap.exists) throw notFound('Customer not found.');
  const customer = userSnap.data() as UserDoc;
  if (customer.role !== 'viewer') throw failedPrecondition('Documents can only be attached to customer accounts.');

  const duplicate = await db.collection('documents').where('storagePath', '==', objectKey).limit(1).get();
  if (!duplicate.empty) throw failedPrecondition('This uploaded file has already been recorded.');

  const meta = await fileMetadata(objectKey);
  if (!meta) throw notFound('The uploaded file could not be found in storage. Please upload it again.');
  const uploaded = await downloadFile(objectKey);
  if (uploaded.length <= 0) throw badRequest('The uploaded file is empty.');
  if (uploaded.length > MAX_UPLOAD_BYTES) throw badRequest('The file must be 3 MB or smaller.');
  if (!(ALLOWED_UPLOAD_MIME as readonly string[]).includes(meta.contentType)) {
    throw badRequest('That file type is not allowed. Use PDF, JPG, PNG or WEBP.');
  }
  assertFileSignature(uploaded, meta.contentType, 'document');

  const seq = await db.runTransaction(async (tx) => {
    const counterRef = db.collection('counters').doc('customerDocumentRef');
    const snap = await tx.get(counterRef);
    const next = ((snap.exists ? (snap.data()?.seq as number) : 0) || 0) + 1;
    tx.set(counterRef, { seq: next, updatedAt: Timestamp.now() }, { merge: true });
    return next;
  });

  const now = Timestamp.now();
  const docId = objectKey.split('/')[2]?.split('-')[0] || db.collection('documents').doc().id;
  const docRef = `BMP/DOC/${currentYear()}/${String(seq).padStart(5, '0')}`;
  const documentDoc: DocumentDoc = {
    id: docId,
    docRef,
    type: 'customer_document',
    label,
    userId,
    bookingId: null,
    version: 1,
    status: 'active',
    fileName,
    mimeType: meta.contentType,
    size: uploaded.length,
    storagePath: objectKey,
    storageProvider: storageProviderForMode(),
    uploadStatus: 'completed',
    generatedAt: now,
    generatedBy: actor.uid,
    generatedByName: actor.name,
    createdAt: now,
  };

  const notifySettings = await getNotificationSettings();
  const notification = buildNotification(
    {
      userId,
      type: 'document_shared',
      title: 'New document shared with you',
      message: `${label} (${docRef}) has been uploaded to your document vault by the society office.`,
      documentId: docId,
      emailTo: notifySettings.notifyOnLetter ? customer.preferredEmail || customer.email : null,
    },
    now,
  );
  const { id: notificationId, ...notificationData } = notification;

  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(db.collection('documents').doc(docId), documentDoc);
  batch.set(db.collection('notifications').doc(notificationId), notificationData);
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'document.uploaded',
      entityType: 'document',
      entityId: docId,
      projectId: customer.projectId ?? undefined,
      summary: `Uploaded "${label}" (${docRef}) for ${customer.fullName} via Cloudflare R2`,
      metadata: { userId, label, fileName, contentType: meta.contentType, size: uploaded.length, objectKey, provider: 'cloudflare-r2' },
      request: requestContext(request),
    }),
  );
  await batch.commit();

  return { documentId: docId, docRef, message: `"${label}" uploaded for ${customer.fullName}.` };
});

// Keep helpers referenced for future template extensions.
void requireBoolean;
void formatDateTime;
