// Generated from src/browser/scripts/privileged-mfa.ts by npm run build:browser. Do not edit.
(function () {
  'use strict';
  const nativeFetch = window.fetch.bind(window);
  let activeFlow = null;
  let stepUpPromise = null;
  let qrEncoderPromise = null;
  function loadQrEncoder() {
    const existing = window.qrcode;
    if (existing) return Promise.resolve(existing);
    if (!qrEncoderPromise) {
      qrEncoderPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/vendor/qrcode.js?v=1.4.4';
        script.onload = () => resolve(window.qrcode);
        script.onerror = () => {
          script.remove();
          reject(new Error('QR code unavailable'));
        };
        document.head.appendChild(script);
      }).catch((error) => {
        qrEncoderPromise = null;
        throw error;
      });
    }
    return qrEncoderPromise;
  }
  function b64urlToBytes(value) {
    const normalized = String(value || '')
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }
  function bytesToB64url(value) {
    if (value === null || value === void 0) return null;
    const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer || value);
    let binary = '';
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function creationOptionsFromJson(options) {
    return {
      ...options,
      challenge: b64urlToBytes(options.challenge),
      user: { ...options.user, id: b64urlToBytes(options.user.id) },
      excludeCredentials: (options.excludeCredentials || []).map((item) => ({ ...item, id: b64urlToBytes(item.id) })),
    };
  }
  function requestOptionsFromJson(options) {
    return {
      ...options,
      challenge: b64urlToBytes(options.challenge),
      allowCredentials: (options.allowCredentials || []).map((item) => ({ ...item, id: b64urlToBytes(item.id) })),
    };
  }
  function registrationToJson(credential) {
    return {
      id: credential.id,
      rawId: bytesToB64url(credential.rawId),
      type: credential.type,
      authenticatorAttachment: credential.authenticatorAttachment || void 0,
      clientExtensionResults: credential.getClientExtensionResults(),
      response: {
        clientDataJSON: bytesToB64url(credential.response.clientDataJSON),
        attestationObject: bytesToB64url(credential.response.attestationObject),
        transports: typeof credential.response.getTransports === 'function' ? credential.response.getTransports() : [],
        publicKeyAlgorithm:
          typeof credential.response.getPublicKeyAlgorithm === 'function'
            ? credential.response.getPublicKeyAlgorithm()
            : void 0,
      },
    };
  }
  function authenticationToJson(credential) {
    return {
      id: credential.id,
      rawId: bytesToB64url(credential.rawId),
      type: credential.type,
      authenticatorAttachment: credential.authenticatorAttachment || void 0,
      clientExtensionResults: credential.getClientExtensionResults(),
      response: {
        clientDataJSON: bytesToB64url(credential.response.clientDataJSON),
        authenticatorData: bytesToB64url(credential.response.authenticatorData),
        signature: bytesToB64url(credential.response.signature),
        userHandle: credential.response.userHandle ? bytesToB64url(credential.response.userHandle) : void 0,
      },
    };
  }
  async function api(path, body, headers = {}) {
    const response = await nativeFetch(path, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body || {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reference = /^[a-f0-9-]{36}$/i.test(payload.reference || '') ? ` Reference: ${payload.reference}` : '';
      throw new Error((payload.error || 'Multi-factor authentication failed.') + reference);
    }
    return payload;
  }
  function ensureDialog() {
    let dialog = document.getElementById('agapayMfaDialog');
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'agapayMfaDialog';
    dialog.className = 'agapay-mfa-dialog';
    dialog.setAttribute('aria-labelledby', 'agapayMfaTitle');
    dialog.innerHTML =
      '<div class="agapay-mfa-card"><div class="agapay-mfa-mark"><img src="/mark.png" alt=""></div><div id="agapayMfaBody"></div></div>';
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (activeFlow && (!activeFlow.required || activeFlow.methods.includes('email'))) cancelFlow();
    });
    document.body.appendChild(dialog);
    return dialog;
  }
  function setBody(html) {
    const dialog = ensureDialog();
    dialog.querySelector('#agapayMfaBody').innerHTML = html;
    if (!dialog.open) dialog.showModal();
  }
  function setMessage(message, tone = '') {
    const target = document.getElementById('agapayMfaMessage');
    if (!target) return;
    target.textContent = message || '';
    target.className = `agapay-mfa-message ${tone}`.trim();
  }
  function closeDialog() {
    const dialog = document.getElementById('agapayMfaDialog');
    if (dialog?.open) dialog.close();
  }
  function cancelFlow() {
    if (activeFlow?.verifying) return;
    const flow = activeFlow;
    activeFlow = null;
    closeDialog();
    flow?.reject(new Error(flow.methods.includes('email') ? 'Verification canceled.' : 'Setup canceled.'));
  }
  function methodButtons(flow) {
    const email = flow.methods.includes('email');
    const passkey =
      flow.enrollmentMethod !== 'totp' &&
      window.PublicKeyCredential &&
      navigator.credentials &&
      (flow.enrollmentRequired || flow.methods.includes('passkey'));
    const totp = flow.enrollmentMethod !== 'passkey' && (flow.enrollmentRequired || flow.methods.includes('totp'));
    return `<div class="agapay-mfa-methods">
      ${email ? '<button type="button" class="agapay-mfa-primary" data-mfa-action="email">Email me a code<span id="agapayMfaEmailHint">Send a six-digit code to the address on file</span></button>' : ''}
      ${passkey ? `<button type="button"${email ? '' : ' class="agapay-mfa-primary"'} data-mfa-action="passkey">Use a passkey<span>Face ID, fingerprint, device PIN, or security key</span></button>` : ''}
      ${totp ? '<button type="button" data-mfa-action="totp">Use an authenticator app<span>Enter a six-digit code</span></button>' : ''}
      ${!flow.enrollmentRequired && flow.methods.includes('recovery') ? '<button type="button" data-mfa-action="recovery">Use a recovery code<span>Single-use emergency access</span></button>' : ''}
    </div>`;
  }
  function renderChoice(flow) {
    setBody(`<div class="agapay-mfa-eyebrow">Protected administrator access</div>
      <h2 id="agapayMfaTitle">${flow.enrollmentMethod === 'passkey' ? 'Add a passkey' : flow.enrollmentMethod === 'totp' ? 'Add an authenticator app' : flow.enrollmentRequired ? 'Secure this account' : 'Confirm it’s you'}</h2>
      <p>${flow.enrollmentMethod === 'passkey' ? 'Follow your device prompt to add another way to verify your identity.' : flow.enrollmentMethod === 'totp' ? 'Add a six-digit authenticator code while keeping your existing sign-in methods.' : flow.enrollmentRequired ? 'Administrator accounts require multi-factor authentication. A passkey is the fastest and strongest option.' : 'Use a registered second factor to finish signing in or approve this sensitive action.'}</p>
      ${methodButtons(flow)}
      ${flow.methods.includes('email') ? '<button type="button" class="agapay-mfa-back" id="agapayMfaCancel">Cancel verification</button>' : !flow.required ? '<button type="button" id="agapayMfaCancel">Cancel setup</button>' : ''}
      <div id="agapayMfaMessage" class="agapay-mfa-message" role="status"></div>`);
    const emailHint = document.getElementById('agapayMfaEmailHint');
    if (emailHint && flow.emailHint) emailHint.textContent = `Send a six-digit code to ${flow.emailHint}`;
    const cancel = document.getElementById('agapayMfaCancel');
    if (cancel) cancel.onclick = cancelFlow;
    document.querySelectorAll('[data-mfa-action]').forEach((button) => {
      button.addEventListener('click', () => chooseMethod(button.dataset.mfaAction));
    });
  }
  async function chooseMethod(method) {
    const flow = activeFlow;
    if (!flow) return;
    document.querySelectorAll('[data-mfa-action]').forEach((button) => {
      button.disabled = true;
    });
    setMessage('Preparing secure verification…');
    try {
      if (method === 'email') {
        await api('/api/mfa/email/send', { pendingToken: flow.pendingToken });
        if (activeFlow === flow) renderCodeEntry('email');
        return;
      }
      if (method === 'passkey') {
        if (activeFlow.enrollmentRequired) await enrollPasskey();
        else await authenticatePasskey();
        return;
      }
      if (method === 'totp') {
        if (activeFlow.enrollmentRequired) await beginTotpEnrollment();
        else renderCodeEntry('totp');
        return;
      }
      renderCodeEntry('recovery');
    } catch (error) {
      if (activeFlow !== flow) return;
      flow.verifying = false;
      renderChoice(flow);
      setMessage(error.message, 'error');
    }
  }
  async function enrollPasskey() {
    const flow = activeFlow;
    const started = await api(
      '/api/mfa/enrollment/options',
      {
        pendingToken: activeFlow.pendingToken,
        method: 'passkey',
        displayName: activeFlow.displayName || 'AGAPAY administrator',
        credentialLabel: flow.enrollmentMethod ? 'Passkey' : 'Primary passkey',
      },
      flow.headers
    );
    if (activeFlow !== flow) return;
    const credential = await navigator.credentials.create({ publicKey: creationOptionsFromJson(started.options) });
    if (activeFlow !== flow) return;
    if (!credential) throw new Error('Passkey setup was cancelled.');
    flow.verifying = true;
    const completed = await api(
      '/api/mfa/enrollment/verify',
      {
        pendingToken: activeFlow.pendingToken,
        method: 'passkey',
        credential: registrationToJson(credential),
      },
      flow.headers
    );
    finishFlow(completed);
  }
  async function authenticatePasskey() {
    if (!activeFlow.passkeyOptions) throw new Error('No registered passkey is available.');
    const credential = await navigator.credentials.get({
      publicKey: requestOptionsFromJson(activeFlow.passkeyOptions),
    });
    if (!credential) throw new Error('Passkey verification was cancelled.');
    const completed = await api('/api/mfa/verify', {
      pendingToken: activeFlow.pendingToken,
      method: 'passkey',
      credential: authenticationToJson(credential),
    });
    finishFlow(completed);
  }
  async function beginTotpEnrollment() {
    const flow = activeFlow;
    const started = await api(
      '/api/mfa/enrollment/options',
      {
        pendingToken: activeFlow.pendingToken,
        method: 'totp',
        displayName: activeFlow.displayName || 'AGAPAY administrator',
      },
      flow?.headers
    );
    if (activeFlow !== flow) return;
    setBody(`<div class="agapay-mfa-eyebrow">Authenticator app</div>
      <h2 id="agapayMfaTitle">Add AGAPAY to your app</h2>
      <p>Open your authenticator app, add an account, and scan this QR code. Then enter the six-digit code from your app below.</p>
      <div id="agapayMfaQr" class="agapay-mfa-qr" role="img" aria-label="Scan to add AGAPAY to your authenticator app">Preparing QR code…</div>
      <details class="agapay-mfa-manual"><summary>Can’t scan? Enter a setup key instead</summary>
      <div class="agapay-mfa-secret"><span>Setup key</span><strong>${started.secret}</strong><button type="button" id="agapayMfaCopySecret">Copy</button></div></details>
      <a class="agapay-mfa-link" href="${started.otpauthUri}">Open authenticator app</a>
      <form id="agapayMfaCodeForm"><label>Six-digit code<input id="agapayMfaCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus></label><button class="agapay-mfa-primary" type="submit">Verify and continue</button></form>
      <button type="button" class="agapay-mfa-back" id="agapayMfaBack">Choose another method</button>
      <div id="agapayMfaMessage" class="agapay-mfa-message"></div>`);
    document.getElementById('agapayMfaCopySecret').onclick = async () => {
      await navigator.clipboard.writeText(started.secret);
      setMessage('Setup key copied.', 'success');
    };
    document.getElementById('agapayMfaBack').onclick = () => renderChoice(activeFlow);
    if (!activeFlow.required) {
      const back = document.getElementById('agapayMfaBack');
      back.textContent = 'Cancel setup';
      back.onclick = cancelFlow;
    }
    document.getElementById('agapayMfaCodeForm').onsubmit = (event) => submitCode(event, 'totp', true);
    const qrTarget = document.getElementById('agapayMfaQr');
    try {
      const createQr = await loadQrEncoder();
      const qr = createQr(0, 'M');
      qr.addData(started.otpauthUri, 'Byte');
      qr.make();
      qrTarget.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
    } catch {
      qrTarget.removeAttribute('role');
      qrTarget.removeAttribute('aria-label');
      qrTarget.textContent = 'QR code unavailable. Use the setup key or open your authenticator app below.';
      qrTarget.nextElementSibling.open = true;
    }
  }
  function renderCodeEntry(method) {
    const recovery = method === 'recovery';
    const email = method === 'email';
    const flow = activeFlow;
    setBody(`<div class="agapay-mfa-eyebrow">${recovery ? 'Emergency access' : email ? 'Email verification' : 'Authenticator app'}</div>
      <h2 id="agapayMfaTitle">Enter your ${recovery ? 'recovery code' : 'six-digit code'}</h2>
      <p id="agapayMfaCodeHelp">${recovery ? 'Each recovery code can be used only once.' : email ? 'Check your email for your verification code.' : 'Use the current code shown for AGAPAY in your authenticator app.'}</p>
      <form id="agapayMfaCodeForm"><label>${recovery ? 'Recovery code' : email ? 'Emailed code' : 'Authenticator code'}<input id="agapayMfaCode" ${recovery ? 'autocomplete="off"' : 'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"'} required autofocus></label><button class="agapay-mfa-primary" type="submit">Verify and continue</button></form>
      ${email ? '<button type="button" class="agapay-mfa-back" id="agapayMfaResend">Resend code</button>' : ''}
      <button type="button" class="agapay-mfa-back" id="agapayMfaBack">${email && flow.methods.length === 1 ? 'Cancel verification' : 'Choose another method'}</button>
      <div id="agapayMfaMessage" class="agapay-mfa-message" role="status"></div>`);
    document.getElementById('agapayMfaBack').onclick = () => {
      if (flow.verifying) return;
      if (email && flow.methods.length === 1) cancelFlow();
      else renderChoice(flow);
    };
    if (email) {
      if (flow.emailHint)
        document.getElementById('agapayMfaCodeHelp').textContent = `We sent a verification code to ${flow.emailHint}.`;
      const resend = document.getElementById('agapayMfaResend');
      resend.onclick = async () => {
        if (flow.verifying) return;
        resend.disabled = true;
        setMessage('Sending a new code…');
        try {
          await api('/api/mfa/email/send', { pendingToken: flow.pendingToken });
          if (resend.isConnected) setMessage('Check your email for the new code.', 'success');
        } catch (error) {
          if (resend.isConnected) setMessage(error.message, 'error');
        } finally {
          resend.disabled = false;
        }
      };
      document.getElementById('agapayMfaCode').focus();
    }
    document.getElementById('agapayMfaCodeForm').onsubmit = (event) => submitCode(event, method, false);
  }
  async function submitCode(event, method, enrollment) {
    event.preventDefault();
    const code = document.getElementById('agapayMfaCode').value.trim();
    const button = event.submitter;
    button.disabled = true;
    activeFlow.verifying = true;
    setMessage('Verifying…');
    try {
      const completed = await api(
        enrollment ? '/api/mfa/enrollment/verify' : '/api/mfa/verify',
        {
          pendingToken: activeFlow.pendingToken,
          method,
          code,
        },
        activeFlow.headers
      );
      finishFlow(completed);
    } catch (error) {
      setMessage(error.message, 'error');
      if (activeFlow) activeFlow.verifying = false;
      button.disabled = false;
      document.getElementById('agapayMfaCode')?.focus();
    }
  }
  function finishFlow(payload) {
    if (Array.isArray(payload.recoveryCodes) && payload.recoveryCodes.length) {
      const codes = payload.recoveryCodes;
      setBody(`<div class="agapay-mfa-eyebrow">Account recovery</div>
        <h2 id="agapayMfaTitle">Save these recovery codes</h2>
        <p>Store them somewhere secure. Each code works once, and AGAPAY will not display this set again.</p>
        <div class="agapay-mfa-recovery-codes">${codes.map((code) => `<code>${code}</code>`).join('')}</div>
        <div class="agapay-mfa-actions"><button type="button" id="agapayMfaCopyCodes">Copy codes</button><button type="button" id="agapayMfaDownloadCodes">Download</button></div>
        <label class="agapay-mfa-confirm"><input type="checkbox" id="agapayMfaCodesSaved"> I saved these codes securely.</label>
        <button type="button" class="agapay-mfa-primary" id="agapayMfaContinue" disabled>Continue</button>`);
      document.getElementById('agapayMfaCopyCodes').onclick = () => navigator.clipboard.writeText(codes.join('\n'));
      document.getElementById('agapayMfaDownloadCodes').onclick = () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(
          new Blob(
            [
              `AGAPAY recovery codes

${codes.join('\n')}
`,
            ],
            { type: 'text/plain' }
          )
        );
        link.download = 'agapay-recovery-codes.txt';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1e3);
      };
      document.getElementById('agapayMfaCodesSaved').onchange = (event) => {
        document.getElementById('agapayMfaContinue').disabled = !event.target.checked;
      };
      document.getElementById('agapayMfaContinue').onclick = () => resolveFlow(payload);
      return;
    }
    resolveFlow(payload);
  }
  function resolveFlow(payload) {
    const flow = activeFlow;
    activeFlow = null;
    closeDialog();
    flow?.resolve(payload);
  }
  function runFlow(flow, options = {}) {
    if (!flow?.mfaRequired) return Promise.resolve(flow);
    if (activeFlow) return Promise.reject(new Error('Another security verification is already open.'));
    return new Promise((resolve, reject) => {
      activeFlow = {
        ...flow,
        methods: Array.isArray(flow.methods) ? flow.methods : [],
        displayName: options.displayName || '',
        required: options.required !== false,
        enrollmentMethod: options.enrollmentMethod,
        headers: options.headers,
        resolve,
        reject,
      };
      renderChoice(activeFlow);
      if (options.enrollmentMethod === 'totp' && activeFlow.enrollmentRequired) chooseMethod('totp');
    });
  }
  function installFetchStepUp() {
    if (window.fetch.__agapayMfaWrapped) return;
    const wrapped = async function (input, init) {
      const request = new Request(input, init);
      const response = await nativeFetch(request.clone());
      if (response.status !== 428 || request.url.includes('/api/mfa/')) return response;
      const payload = await response
        .clone()
        .json()
        .catch(() => ({}));
      if (payload.code !== 'mfa_step_up_required') return response;
      if (!stepUpPromise) {
        const authorization = request.headers.get('Authorization') || '';
        const identityEmail = request.headers.get('X-AGAPAY-User-Email') || '';
        const donorEmail = request.headers.get('X-AGAPAY-Donor-Email') || '';
        const stepUpHeaders = {};
        if (authorization) stepUpHeaders.Authorization = authorization;
        if (identityEmail) stepUpHeaders['X-AGAPAY-User-Email'] = identityEmail;
        if (donorEmail) stepUpHeaders['X-AGAPAY-Donor-Email'] = donorEmail;
        stepUpPromise = api(
          '/api/mfa/step-up',
          {
            principalType: payload.principalType,
            principalId: payload.principalId,
          },
          stepUpHeaders
        )
          .then((flow) => runFlow(flow))
          .finally(() => {
            stepUpPromise = null;
          });
      }
      await stepUpPromise;
      return nativeFetch(request.clone());
    };
    wrapped.__agapayMfaWrapped = true;
    window.fetch = wrapped;
  }
  window.AgapayMfa = {
    runFlow,
    installFetchStepUp,
    loadQrEncoder,
    isSupported: () => Boolean(window.PublicKeyCredential && navigator.credentials),
  };
})();
