/* Tonearm — giriş / kayıt */
(function (TA) {
  'use strict';
  const { esc } = TA.u;
  const ui = TA.ui, api = TA.api, icon = ui.icon;
  const P = (TA.pages = TA.pages || {});

  const art = (seed, quote) => `
    <div class="auth__art">
      ${TA.musicScene(seed, 900, 1100, { align: 'xMidYMin', rec: { x: 0.56, y: 0.25, r: 0.2 }, arm: true })}
      <div class="auth__quote display">${quote}</div>
      <div class="auth__foot mono">Tonearm · BIL372</div>
    </div>`;

  function showErr(form, err) {
    const box = form.querySelector('.form-err');
    box.textContent = err.message || 'Something went wrong.';
    box.hidden = false;
  }

  P.login = async (root, { query }) => {
    const next = query.next || '/feed';
    const demo = TA.config.DEMO_ACCOUNTS || [];
    root.innerHTML = `
      <div class="auth">
        ${art(5, 'Each spin<br>leaves<br><em>a mark.</em>')}
        <div class="auth__side">
          <form class="aform" id="login-form" novalidate>
            <p class="eyebrow mono"><span class="sq"></span>Welcome back</p>
            <h1 class="display aform__title">Sign in</h1>
            <div class="field"><label class="label" for="lg-login">Username or email</label><input id="lg-login" name="login" class="input input--lg" autocomplete="username" required autofocus></div>
            <div class="field"><label class="label" for="lg-pass">Password</label><input id="lg-pass" name="password" type="password" class="input input--lg" autocomplete="current-password" required></div>
            <div class="form-err" role="alert" hidden></div>
            <button class="btn btn--primary btn--lg btn--block">Sign in ${icon('arrowR')}</button>
            <p class="aform__alt">No account yet? <a href="#/register${next !== '/feed' ? '?next=' + encodeURIComponent(next) : ''}">Create one</a></p>
            ${demo.length ? `<div class="demo-acc">
              <span class="mono faint">Demo accounts · password = username</span>
              <div class="chips">
                ${demo.map((a, i) => `<button type="button" class="chip" data-demo="${i}">${esc(a.login)} · ${esc(a.role)}</button>`).join('')}
              </div>
            </div>` : ''}
          </form>
        </div>
      </div>`;
    const form = root.querySelector('#login-form');
    const submit = async () => {
      try {
        const res = await api.auth.login({ login: form.login.value, password: form.password.value });
        TA.login(res);
        ui.toast('Welcome, ' + (res.user.display_name || res.user.username));
        TA.go(next);
      } catch (err) { showErr(form, err); }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-demo]');
      if (!b) return;
      const acc = demo[+b.dataset.demo];
      form.login.value = acc.login;
      form.password.value = acc.password;
      submit();
    });
  };

  P.register = async (root, { query }) => {
    const next = query.next || '/explore';
    root.innerHTML = `
      <div class="auth">
        ${art(23, 'Listen.<br>Rate.<br><em>Archive.</em>')}
        <div class="auth__side">
          <form class="aform" id="reg-form" novalidate>
            <p class="eyebrow mono"><span class="sq"></span>New account · users INSERT</p>
            <h1 class="display aform__title">Sign up</h1>
            <div class="fgrid">
              <div class="field"><label class="label" for="rg-u">Username</label><input id="rg-u" name="username" class="input" maxlength="30" autocomplete="username" required autofocus pattern="[a-z0-9_.]{3,30}"><span class="hint">3–30 characters · a-z, 0-9, _ and .</span></div>
              <div class="field"><label class="label" for="rg-dn">Display name <span class="faint">— optional</span></label><input id="rg-dn" name="display_name" class="input" maxlength="60" autocomplete="name"></div>
              <div class="field span-2"><label class="label" for="rg-e">Email</label><input id="rg-e" name="email" type="email" class="input" maxlength="255" autocomplete="email" required></div>
              <div class="field"><label class="label" for="rg-p">Password</label><input id="rg-p" name="password" type="password" class="input" autocomplete="new-password" required minlength="6"><span class="hint">At least 6 characters</span></div>
              <div class="field"><label class="label" for="rg-p2">Confirm password</label><input id="rg-p2" name="password2" type="password" class="input" autocomplete="new-password" required></div>
            </div>
            <div class="form-err" role="alert" hidden></div>
            <button class="btn btn--primary btn--lg btn--block">Create account ${icon('arrowR')}</button>
            <p class="aform__alt">Already have an account? <a href="#/login">Sign in</a></p>
          </form>
        </div>
      </div>`;
    const form = root.querySelector('#reg-form');
    form.username.addEventListener('input', () => { form.username.value = form.username.value.toLowerCase(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (form.password.value !== form.password2.value) return showErr(form, { message: 'Passwords do not match.' });
      try {
        const res = await api.auth.register({
          username: form.username.value, display_name: form.display_name.value, email: form.email.value, password: form.password.value,
        });
        TA.login(res);
        ui.toast('Account created. Welcome, @' + res.user.username);
        TA.go(next);
      } catch (err) { showErr(form, err); }
    });
  };
})(window.TA);
