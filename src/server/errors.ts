/** The member may not do this. Everything that refuses on permission grounds is a Forbidden. */
export class Forbidden extends Error {
  constructor(message = "You don't have permission to do that.") { super(message); this.name = 'Forbidden'; }
}
/** Nobody is signed in. Route handlers answer 401 for this and 403 for any other Forbidden. */
export class NotSignedIn extends Forbidden {
  constructor() { super('Please sign in first.'); this.name = 'NotSignedIn'; }
}
/** Signed in, but not an active member of this family tree. */
export class NotAMember extends Forbidden {
  constructor() { super("You don't have access to this family tree."); this.name = 'NotAMember'; }
}
/** An access change that was refused. The message is meant to be shown as it is. */
export class AccessError extends Error {
  constructor(message: string) { super(message); this.name = 'AccessError'; }
}
