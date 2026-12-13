// A clear "no" from the rules. Its message may be shown to people as it is. Never put names, phones, notes, links or passwords in it.
export class Refusal extends Error {
  readonly status: number;
  readonly code: string;
  readonly more: Record<string, unknown>;
  constructor(status: number, code: string, message: string, more: Record<string, unknown> = {}) {
    super(message);
    this.status = status; this.code = code; this.more = more;
  }
}
export const no = (code: string, message: string, more?: Record<string, unknown>) => new Refusal(409, code, message, more);
export const invalid = (fields: Record<string, string>) => new Refusal(400, 'invalid', Object.values(fields).join(' '), { fields });
