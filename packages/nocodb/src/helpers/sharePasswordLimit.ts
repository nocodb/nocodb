/** CE has no attempt limit; see the EE override. */
export async function verifyWithAttemptLimit(params: {
  /** Who is guessing at what, e.g. `user:<userId>:<viewId>`. */
  scope: string;
  storedPassword: string;
  inputPassword: string | undefined;
  verify: () => Promise<boolean>;
}): Promise<boolean> {
  return params.verify();
}
