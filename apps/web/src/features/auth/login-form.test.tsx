import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { LoginForm } from './login-form';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
const auth = vi.hoisted(() => ({ requestSignInCode: vi.fn(), signInWithCode: vi.fn() }));
const actions = vi.hoisted(() => ({ saveLocale: vi.fn() }));
const client = vi.hoisted(() => ({ api: { GET: vi.fn() } }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('./api', () => auth);
vi.mock('./actions', () => actions);
vi.mock('@/lib/api/client', () => client);

const EMAIL = 'reception@demo-gym.test';

function renderForm() {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <LoginForm />
    </NextIntlClientProvider>,
  );
}

async function reachCodeStep() {
  auth.requestSignInCode.mockResolvedValue('ok');
  renderForm();
  await userEvent.type(screen.getByLabelText('Email address'), `  ${EMAIL.toUpperCase()} `);
  await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
  await screen.findByLabelText('Code from the email');
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('LoginForm', () => {
  it('asks for a valid email before sending anything', async () => {
    renderForm();

    await userEvent.type(screen.getByLabelText('Email address'), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(auth.requestSignInCode).not.toHaveBeenCalled();
  });

  it('sends the code to the normalised email and asks for it without saying whether the account exists', async () => {
    await reachCodeStep();

    expect(auth.requestSignInCode).toHaveBeenCalledWith({ email: EMAIL });
    expect(
      screen.getByText(
        `If ${EMAIL} has an account, we've sent it a code. It's valid for 10 minutes.`,
      ),
    ).toBeInTheDocument();
  });

  it('says when there were too many code requests', async () => {
    auth.requestSignInCode.mockResolvedValue('tooManyTries');
    renderForm();

    await userEvent.type(screen.getByLabelText('Email address'), EMAIL);
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many tries.');
  });

  it('checks the code has 6 digits before sending it', async () => {
    await reachCodeStep();

    await userEvent.type(screen.getByLabelText('Code from the email'), '123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter all 6 digits.')).toBeInTheDocument();
    expect(auth.signInWithCode).not.toHaveBeenCalled();
  });

  it('marks a wrong code on the field', async () => {
    await reachCodeStep();
    auth.signInWithCode.mockResolvedValue('wrongCode');

    await userEvent.type(screen.getByLabelText('Code from the email'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText(/That code is wrong or has expired/)).toBeInTheDocument();
    expect(screen.getByLabelText('Code from the email')).toHaveAttribute('aria-invalid', 'true');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('signs in, keeps the user’s language and goes to their area', async () => {
    await reachCodeStep();
    auth.signInWithCode.mockResolvedValue('ok');
    client.api.GET.mockResolvedValue({
      data: {
        user: { id: '1', name: 'Demo Reception', email: EMAIL, role: 'reception', locale: 'bs' },
        gym: { id: '2', name: 'Demo Gym', slug: 'demo-gym' },
      },
    });

    await userEvent.type(screen.getByLabelText('Code from the email'), ' 123456 ');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledWith('/reception'));
    expect(auth.signInWithCode).toHaveBeenCalledWith({ email: EMAIL, code: '123456' });
    expect(actions.saveLocale).toHaveBeenCalledWith('bs');
  });

  it('goes back to the email step and can send a new code', async () => {
    await reachCodeStep();

    await userEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    expect(await screen.findByRole('status')).toHaveTextContent("We've sent a new code.");

    await userEvent.click(screen.getByRole('button', { name: 'Use another email' }));
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
  });
});
