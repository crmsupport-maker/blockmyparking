import { REGION } from './config';
import { db } from './firebase';
import { defineCallable } from './https';
import { consumeRateLimit } from './rateLimit';
import { asRecord, requireString } from './validate';
import {
  anonymousRateLimitKey,
  isValidVerificationId,
  toPublicVerification,
  VERIFICATION_COLLECTION,
  type PublicVerification,
} from './documentVerification';

/**
 * Public allotment-letter verification.
 *
 * Works without login (no auth requirement is imposed here) but is rate
 * limited per hashed client IP. It is strictly read-only: it never touches
 * allocation, booking or document data, and returns only non-personal fields.
 * Unknown, malformed and guessed ids all produce the same "invalid" answer.
 */
export const verifyAllotmentLetter = defineCallable<{ verificationId: string }, PublicVerification>(
  { region: REGION },
  async (request) => {
    const payload = asRecord(request.data);
    const verificationId = requireString(payload.verificationId, 'Verification id', { min: 20, max: 64 });
    const ip = request.rawRequest?.ip;
    await consumeRateLimit(anonymousRateLimitKey(ip), 'verifyDocument', 30, 3600);

    if (!isValidVerificationId(verificationId)) {
      return toPublicVerification(null, Date.now());
    }
    const snap = await db.collection(VERIFICATION_COLLECTION).doc(verificationId).get();
    return toPublicVerification(snap.exists ? snap.data() : null, Date.now());
  },
);
