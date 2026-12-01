<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { base } from '$app/paths';
  import { page } from '$app/stores';
  import {
    currentUser,
    isLoadingAuth,
    isPasswordRecovery,
    sendPasswordReset,
    updateUserPassword,
    exchangeAuthCode,
    waitForAuth,
    type AuthUser
  } from '$lib/auth';

  let email = $state('');
  let newPassword = $state('');
  let confirmPassword = $state('');
  let isSending = $state(false);
  let isUpdating = $state(false);
  let errorMessage = $state('');
  let successMessage = $state('');
  let isRecoveryMode = $state(false);
  let isCheckingSession = $state(true);
  let activeUser = $state<AuthUser | null>(null);

  const unsubUser = currentUser.subscribe((value) => {
    activeUser = value;
  });

  const unsubRecovery = isPasswordRecovery.subscribe((value) => {
    if (value) {
      isRecoveryMode = true;
    }
  });

  const unsubLoading = isLoadingAuth.subscribe((value) => {
    isCheckingSession = value;
  });

  function mapSupabaseError(error: unknown): string {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: string }).code)
        : '';
    const message =
      typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: string }).message)
        : '';

    if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') {
      return 'Too many reset requests. Please wait a moment before trying again.';
    }
    if (code === 'same_password') {
      return 'New password must be different from your current password.';
    }
    if (code === 'weak_password') {
      return 'Password is too weak. Use at least 6 characters.';
    }
    return message || 'Unable to process password reset. Please try again.';
  }

  async function handleRequestReset(event: Event) {
    event.preventDefault();
    errorMessage = '';
    successMessage = '';

    if (!email.trim()) {
      errorMessage = 'Please enter your email address.';
      return;
    }

    isSending = true;
    try {
      await sendPasswordReset(email.trim());
      successMessage = `If an account exists for ${email.trim()}, a password reset link has been sent.`;
      email = '';
    } catch (error) {
      errorMessage = mapSupabaseError(error);
    } finally {
      isSending = false;
    }
  }

  async function handleUpdatePassword(event: Event) {
    event.preventDefault();
    errorMessage = '';
    successMessage = '';

    if (newPassword.length < 6) {
      errorMessage = 'Password must be at least 6 characters long.';
      return;
    }
    if (newPassword !== confirmPassword) {
      errorMessage = 'Passwords do not match.';
      return;
    }

    isUpdating = true;
    try {
      await updateUserPassword(newPassword);
      successMessage = 'Your password has been updated. Redirecting to dashboard...';
      newPassword = '';
      confirmPassword = '';
      setTimeout(() => {
        goto(base + '/dashboard', { replaceState: true });
      }, 1200);
    } catch (error) {
      errorMessage = mapSupabaseError(error);
    } finally {
      isUpdating = false;
    }
  }

  onMount(() => {
    void (async () => {
      const code = $page.url.searchParams.get('code');
      const type = $page.url.searchParams.get('type');
      const hash = typeof window !== 'undefined' ? window.location.hash : '';

      if (type === 'recovery' || hash.includes('type=recovery')) {
        isRecoveryMode = true;
      }

      if (code) {
        try {
          await exchangeAuthCode(code);
          isRecoveryMode = true;
        } catch (error) {
          errorMessage = mapSupabaseError(error);
        }
      }

      const user = await waitForAuth();
      if (user && (isRecoveryMode || $isPasswordRecovery)) {
        isRecoveryMode = true;
      }
      isCheckingSession = false;
    })();

    return () => {
      unsubUser();
      unsubRecovery();
      unsubLoading();
    };
  });
</script>

<svelte:head>
  <title>Reset Password - RapidTools</title>
</svelte:head>

<div class="reset-page">
  <div class="reset-card">
    <a class="back-link" href="{base}/">
      ← Back to sign in
    </a>

    {#if isCheckingSession}
      <div class="status-box" role="status" aria-live="polite">
        <div class="spinner" aria-hidden="true"></div>
        <p>Checking recovery session…</p>
      </div>
    {:else if isRecoveryMode && activeUser}
      <h1 class="heading">Set a new password</h1>
      <p class="lede">
        Updating password for <strong>{activeUser.email}</strong>.
      </p>

      <form class="form" onsubmit={handleUpdatePassword}>
        <div class="field">
          <label for="new-password">New password</label>
          <input
            id="new-password"
            type="password"
            bind:value={newPassword}
            minlength="6"
            required
            autocomplete="new-password"
            disabled={isUpdating}
          />
        </div>

        <div class="field">
          <label for="confirm-password">Confirm new password</label>
          <input
            id="confirm-password"
            type="password"
            bind:value={confirmPassword}
            minlength="6"
            required
            autocomplete="new-password"
            disabled={isUpdating}
          />
        </div>

        {#if errorMessage}
          <div class="alert error" role="alert">{errorMessage}</div>
        {/if}
        {#if successMessage}
          <div class="alert success" role="status">{successMessage}</div>
        {/if}

        <button type="submit" class="submit-btn" disabled={isUpdating}>
          {isUpdating ? 'Updating password…' : 'Update password'}
        </button>
      </form>
    {:else}
      <h1 class="heading">Reset your password</h1>
      <p class="lede">
        Enter your RapidTools email address and we will send you a password reset link.
      </p>

      <form class="form" onsubmit={handleRequestReset}>
        <div class="field">
          <label for="reset-email">Email</label>
          <input
            id="reset-email"
            type="email"
            bind:value={email}
            required
            autocomplete="email"
            inputmode="email"
            placeholder="name@rapidcleanillawarra.com.au"
            disabled={isSending}
          />
        </div>

        {#if errorMessage}
          <div class="alert error" role="alert">{errorMessage}</div>
        {/if}
        {#if successMessage}
          <div class="alert success" role="status">{successMessage}</div>
        {/if}

        <button type="submit" class="submit-btn" disabled={isSending}>
          {isSending ? 'Sending link…' : 'Send reset link'}
        </button>
      </form>
    {/if}
  </div>
</div>

<style>
  .reset-page {
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    background: linear-gradient(145deg, #111827 0%, #0f172a 48%, #1e293b 100%);
    font-family: 'DM Sans', 'Segoe UI', sans-serif;
  }

  .reset-card {
    width: 100%;
    max-width: 26rem;
    padding: 2rem;
    border-radius: 0.5rem;
    border: 1px solid #e2e8f0;
    background: #ffffff;
    color: #0f172a;
    box-shadow: 0 20px 40px rgba(0, 0, 0, 0.25);
  }

  .back-link {
    display: inline-block;
    margin-bottom: 1.25rem;
    font-size: 0.875rem;
    font-weight: 500;
    color: #475569;
    text-decoration: none;
  }

  .back-link:hover {
    color: #111827;
    text-decoration: underline;
  }

  .heading {
    margin: 0 0 0.4rem;
    font-size: 1.35rem;
    font-weight: 700;
    color: #111827;
  }

  .lede {
    margin: 0 0 1.5rem;
    font-size: 0.925rem;
    line-height: 1.45;
    color: #64748b;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 1.05rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .field label {
    font-size: 0.875rem;
    font-weight: 600;
    color: #111827;
  }

  .field input {
    width: 100%;
    box-sizing: border-box;
    padding: 0.75rem 0.85rem;
    border: 1px solid #cbd5e1;
    border-radius: 0.375rem;
    font: inherit;
    font-size: 1rem;
    color: #0f172a;
    background: #ffffff;
  }

  .field input:focus {
    outline: none;
    border-color: #111827;
    box-shadow: 0 0 0 3px rgba(250, 204, 21, 0.45);
  }

  .alert {
    padding: 0.75rem 0.85rem;
    border-radius: 0.375rem;
    font-size: 0.875rem;
    line-height: 1.4;
  }

  .alert.error {
    border: 1px solid #fed7aa;
    background: #fff7ed;
    color: #9a3412;
  }

  .alert.success {
    border: 1px solid #bbf7d0;
    background: #f0fdf4;
    color: #166534;
  }

  .submit-btn {
    margin-top: 0.25rem;
    width: 100%;
    padding: 0.85rem 1.25rem;
    border: none;
    border-radius: 0.375rem;
    background: #111827;
    color: #facc15;
    font-size: 1rem;
    font-weight: 700;
    cursor: pointer;
  }

  .submit-btn:hover:not(:disabled) {
    background: #1f2937;
  }

  .submit-btn:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .status-box {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 1rem 0;
    color: #475569;
    font-size: 0.95rem;
  }

  .spinner {
    width: 1.25rem;
    height: 1.25rem;
    border: 2px solid #cbd5e1;
    border-top-color: #111827;
    border-radius: 50%;
    animation: spin 0.75s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
