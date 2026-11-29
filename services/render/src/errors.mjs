/**
 * Every failure a caller can see. `code` is the RenderError code of the
 * client (src/features/smart-documents/fidelity/rendering/contract.ts);
 * `message` is safe to show to a teacher — it never contains a path, a
 * stack trace or anything from the document.
 */
export class RenderRejection extends Error {
  /** @param {number} status @param {string} code @param {string} message */
  constructor(status, code, message) {
    super(message)
    this.name = 'RenderRejection'
    this.status = status
    this.code = code
  }
}

export const reject = (status, code, message) => new RenderRejection(status, code, message)
