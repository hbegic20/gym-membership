import type { RequestSignInCodeInput, SignInWithCodeInput } from '@gym/shared';

const AUTH_PATH = '/api/auth';

export type AuthCallResult = 'ok' | 'tooManyTries' | 'failed';
export type SignInResult = AuthCallResult | 'wrongCode';

async function post(path: string, body?: object): Promise<number> {
  try {
    const response = await fetch(`${AUTH_PATH}${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    return response.status;
  } catch {
    return 0;
  }
}

function resultOf(status: number): AuthCallResult {
  if (status >= 200 && status < 300) {
    return 'ok';
  }
  return status === 429 ? 'tooManyTries' : 'failed';
}

const WRONG_CODE_STATUS = 400;

export async function requestSignInCode({
  email,
}: RequestSignInCodeInput): Promise<AuthCallResult> {
  return resultOf(await post('/email-otp/send-verification-otp', { email, type: 'sign-in' }));
}

export async function signInWithCode({ email, code }: SignInWithCodeInput): Promise<SignInResult> {
  const status = await post('/sign-in/email-otp', { email, otp: code });
  return status === WRONG_CODE_STATUS ? 'wrongCode' : resultOf(status);
}

export async function signOut(): Promise<AuthCallResult> {
  return resultOf(await post('/sign-out'));
}
