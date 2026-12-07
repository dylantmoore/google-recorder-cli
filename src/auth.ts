/**
 * Google Recorder CLI - Authentication
 *
 * Manages cookie-based authentication for the Google Recorder API.
 * Cookies are extracted from Chrome DevTools and stored locally.
 */

import { join } from 'node:path';
import { homedir } from 'node:os';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as readline from 'node:readline';
import type { AuthData } from './types.js';

const CONFIG_DIR = join(homedir(), '.config', 'google-recorder');
const AUTH_FILE = join(CONFIG_DIR, 'auth.json');

/** Host that serves the Recorder gRPC-web PlaybackService. */
const RECORDER_API_HOST = 'pixelrecorder-pa.clients6.google.com';

/**
 * Public `X-Goog-Api-Key` used by the recorder.google.com web app.
 *
 * It ships in the frontend bundle, so it is not a secret — but it can rotate.
 * The browser login captures the *live* key from network traffic and uses that
 * first; this constant is only the last-resort fallback for sessions where no
 * Recorder request is observed (e.g. an expired login that never reaches the app).
 */
export const DEFAULT_API_KEY = 'AIzaSyCqafaaFzCP07GzWUSRw0oXErxSlrEX2Ro';

/** Pull the SAPISID value out of a raw `Cookie:` header string. */
export function extractSapisid(cookies: string): string | null {
  const match = cookies.match(/SAPISID=([^;]+)/);
  return match ? match[1] : null;
}

// ============================================================================
// Auth File Operations
// ============================================================================

export function getAuthFilePath(): string {
  return AUTH_FILE;
}

export function loadAuth(): AuthData | null {
  if (!existsSync(AUTH_FILE)) {
    return null;
  }
  try {
    const content = readFileSync(AUTH_FILE, 'utf-8');
    const data = JSON.parse(content);
    // Handle legacy format (authUser might not exist)
    if (data.authUser === undefined) {
      data.authUser = 0;
    }
    return data as AuthData;
  } catch {
    return null;
  }
}

export function saveAuth(cookies: string, authUser: number, apiKey?: string): void {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  }

  const sapisid = extractSapisid(cookies);
  if (!sapisid) {
    throw new Error('SAPISID cookie not found in provided cookies');
  }

  // Prefer the freshly captured key, then a previously saved one, then the
  // built-in public web key. The key is required: without it Google rejects
  // every call with 403 "Method doesn't allow unregistered callers".
  const existingAuth = loadAuth();
  const resolvedApiKey = apiKey || existingAuth?.apiKey || DEFAULT_API_KEY;

  const data: AuthData = {
    sapisid,
    cookies,
    authUser,
    apiKey: resolvedApiKey,
    savedAt: new Date().toISOString(),
  };

  writeFileSync(AUTH_FILE, JSON.stringify(data, null, 2), { mode: 0o600 });
}

/**
 * Update just the API key on an existing auth file, ignoring failures.
 * Used when the key is recovered lazily (e.g. on a 403 during a normal command).
 */
export function persistApiKey(apiKey: string): void {
  if (!apiKey) return;
  const auth = loadAuth();
  if (!auth || auth.apiKey === apiKey) return;
  try {
    auth.apiKey = apiKey;
    writeFileSync(AUTH_FILE, JSON.stringify(auth, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal — the in-memory auth still has the new key.
  }
}

export function saveApiKey(apiKey: string): void {
  const auth = loadAuth();
  if (!auth) {
    console.error('No auth file found. Run `google-recorder auth` first.');
    process.exit(1);
  }
  auth.apiKey = apiKey;
  writeFileSync(AUTH_FILE, JSON.stringify(auth, null, 2), { mode: 0o600 });
}

// ============================================================================
// Auth Testing
// ============================================================================

export async function testAuth(): Promise<boolean> {
  const auth = loadAuth();
  if (!auth) return false;
  return testAuthData(auth);
}

/**
 * Test a specific set of credentials + API key against GetRecordingList.
 *
 * Takes explicit values (rather than reading auth.json) so the browser login
 * can validate freshly captured cookies/keys before deciding what to save.
 */
export async function testAuthData(
  data: Pick<AuthData, 'sapisid' | 'cookies' | 'authUser' | 'apiKey'>
): Promise<boolean> {
  const timestamp = Math.floor(Date.now() / 1000);
  const hash = createHash('sha1')
    .update(`${timestamp} ${data.sapisid} https://recorder.google.com`)
    .digest('hex');

  try {
    const response = await fetch(
      `https://${RECORDER_API_HOST}/$rpc/java.com.google.wireless.android.pixel.recorder.protos.PlaybackService/GetRecordingList`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json+protobuf',
          'X-Goog-Api-Key': data.apiKey,
          'Authorization': `SAPISIDHASH ${timestamp}_${hash}`,
          'X-Goog-AuthUser': String(data.authUser),
          'Origin': 'https://recorder.google.com',
          'Cookie': data.cookies,
        },
        body: JSON.stringify([[{ '1': timestamp }], 1]),
      }
    );
    return response.ok;
  } catch {
    return false;
  }
}

// ============================================================================
// Interactive Auth Command
// ============================================================================

export async function runAuthCommand(options: { check?: boolean; authuser?: string }): Promise<void> {
  console.log('Google Recorder Authentication');
  console.log('==============================\n');

  if (options.check) {
    const auth = loadAuth();
    if (!auth) {
      console.log('No authentication found.');
      console.log(`Auth file: ${AUTH_FILE}`);
      console.log('\nRun `google-recorder auth` to authenticate.');
      process.exit(1);
    }

    console.log(`Auth file: ${AUTH_FILE}`);
    console.log(`Auth user: ${auth.authUser}`);
    console.log(`API key:   ${auth.apiKey ? `${auth.apiKey.slice(0, 8)}...${auth.apiKey.slice(-4)}` : '(none - will use the built-in web key)'}`);
    console.log(`Saved at:  ${auth.savedAt}`);
    console.log('\nTesting authentication...');

    const valid = await testAuth();
    if (valid) {
      console.log('Authentication is valid.');
    } else {
      console.log('Authentication is invalid or expired.');
      console.log('Run `google-recorder auth` to re-authenticate.');
      process.exit(1);
    }
    return;
  }

  // Determine authUser
  const authUser = options.authuser !== undefined ? parseInt(options.authuser) : 0;
  if (isNaN(authUser) || authUser < 0) {
    console.error('Error: --authuser must be a non-negative integer');
    process.exit(1);
  }

  console.log('To authenticate, copy your cookies from Chrome DevTools:\n');
  console.log('1. Open https://recorder.google.com in Chrome');
  console.log('2. Open DevTools (Cmd+Option+I on Mac, F12 on Windows)');
  console.log('3. Go to the Network tab and refresh the page');
  console.log('4. Click any request to pixelrecorder-pa.clients6.google.com');
  console.log('5. In the Headers tab, find "Cookie" under Request Headers');
  console.log('6. Right-click the cookie value and select "Copy value"');
  console.log('7. Paste below and press Enter\n');

  if (authUser !== 0) {
    console.log(`Using auth user index: ${authUser}\n`);
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  rl.question('Cookies: ', async (cookies) => {
    rl.close();

    if (!cookies.trim()) {
      console.log('No cookies provided. Exiting.');
      process.exit(1);
    }

    try {
      saveAuth(cookies.trim(), authUser);
      console.log(`\nCookies saved to ${AUTH_FILE}`);
      console.log(`Auth user index: ${authUser}`);

      console.log('\nTesting authentication...');
      const valid = await testAuth();
      if (valid) {
        console.log('Authentication successful!');
      } else {
        console.log('Authentication test failed. Cookies may be invalid.');
        console.log('\nTroubleshooting:');
        console.log('- Make sure you copied the full Cookie header value');
        console.log('- Check that you are logged in at recorder.google.com');
        console.log('- If you have multiple Google accounts, use --authuser N');
        console.log('  to set the correct account index (0, 1, 2, etc.)');
        process.exit(1);
      }
    } catch (error) {
      console.error(`\nError: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });
}
