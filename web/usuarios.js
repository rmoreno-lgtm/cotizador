(() => {
  const $ = (id) => document.getElementById(id);
  const listaEl = $('usr-lista');
  const form = $('usr-form');
  const msgEl = $('usr-mensaje');
  const principalEl = $('usr-principal-info');
  if (!listaEl || !form) return;

  const ETIQUETAS = {
    'gastos-medicos': 'Gastos Médicos',
    retiro: 'Retiro',
    ppr: 'PPR',
    educacion: 'Educación',
    trasciende: 'Trasciende',
    total: 'Dotal',
    'hombre-clave': 'Hombre Clave',
    autos: 'Autos',
    tramites: 'Trámites',
    usuarios: 'Usuarios',
    'app-emision': 'App Trámites GNP',
    'app-expedientes': 'App Expedientes',
    'app-cotizar': 'App Cotizar',
    'app-hospitales': 'App Hospitales',
    'app-notificaciones': 'App Notif.'
  };

  let editandoId = null;
  let principalActual = null;

  function asegurarOpcionEmpresa(selectEl, valor) {
    if (!selectEl || !valor) return;
    const existe = [...selectEl.options].some((o) => o.value === valor);
    if (!existe) {
      const opt = document.createElement('option');
      opt.value = valor;
      opt.textContent = valor;
      selectEl.append(opt);
    }
  }

  function el(tag, props = {}, ...hijos) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null) continue;
      if (k === 'className') n.className = v;
      else if (k === 'textContent') n.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
      else n.setAttribute(k, v);
    }
    for (const h of hijos) if (h !== undefined && h !== null) n.append(h);
    return n;
  }

  function aviso(texto) {
    if (msgEl) msgEl.textContent = texto || '';
  }

  async function pedir(url, opts = {}) {
    const res = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json' } });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'No se pudo completar la operación.');
    }
    return res.status === 204 ? null : await res.json();
  }

  function marcarPermisos(lista) {
    for (const cb of form.querySelectorAll('[name=permisos]')) {
      cb.checked = lista.includes(cb.value);
    }
  }

  function actualizarEstadoRol() {
    const esAdmin = form.rol.value === 'admin';
    const box = $('usr-permisos-box');
    if (box) box.style.opacity = esAdmin ? '0.55' : '1';
    for (const cb of form.querySelectorAll('[name=permisos]')) {
      cb.disabled = esAdmin;
      if (esAdmin) cb.checked = true;
    }
  }

  function marcarAppPushRules(reglas) {
    const r = reglas && typeof reglas === 'object' ? reglas : {};
    for (const cb of form.querySelectorAll('[name=appPushRules]')) {
      cb.checked = r[cb.value] !== false;
    }
  }

  function leerAppPushRules() {
    const out = {};
    for (const cb of form.querySelectorAll('[name=appPushRules]')) {
      out[cb.value] = cb.checked;
    }
    return out;
  }

  function limpiarFormulario() {
    editandoId = null;
    form.reset();
    form.usuario.disabled = false;
    form.activo.checked = true;
    form.rol.value = 'equipo';
    marcarPermisos(['gastos-medicos', 'retiro', 'ppr', 'trasciende', 'total', 'hombre-clave', 'autos', 'tramites', 'app-emision', 'app-expedientes', 'app-cotizar', 'app-hospitales', 'app-notificaciones']);
    marcarAppPushRules({ activada: true, enProceso: true, emitida: true, rechazada: true, cotizaciones: true });
    actualizarEstadoRol();
    $('usr-form-titulo').textContent = 'Nuevo usuario / integrante';
    $('usr-guardar').textContent = 'Crear usuario';
    $('usr-cancelar').hidden = true;
    $('usr-pass-hint').textContent = '(mínimo 6 caracteres)';
  }

  function abrirEdicion(u) {
    editandoId = u.id;
    form.nombre.value = u.nombre || '';
    form.usuario.value = u.usuario || '';
    form.usuario.disabled = true;
    asegurarOpcionEmpresa(form.empresa, u.empresa || '');
    form.empresa.value = u.empresa || '';
    form.rol.value = u.rol || 'equipo';
    form.correo.value = u.correo || '';
    form.whatsapp.value = u.whatsapp || '';
    form.password.value = '';
    form.activo.checked = u.activo !== false;
    marcarPermisos(u.permisos || []);
    marcarAppPushRules(u.appPushRules);
    actualizarEstadoRol();
    $('usr-form-titulo').textContent = 'Editar usuario: ' + u.nombre;
    $('usr-guardar').textContent = 'Guardar cambios';
    $('usr-cancelar').hidden = false;
    $('usr-pass-hint').textContent = '(dejar vacío para mantener la actual)';
    form.nombre.focus();
  }

  function renderLista(usuarios) {
    const tarjetas = [];
    if (principalActual) {
      const p = principalActual;
      tarjetas.push(
        el(
          'article',
          { className: 'usr-card', style: 'border-left-color:#f97316;background:#fffbf5' },
          el(
            'div',
            { className: 'usr-card-head' },
            el(
              'div',
              {},
              el('strong', { textContent: p.nombre || 'Administrador Principal' }),
              el('span', { className: 'usr-username', textContent: '@' + p.usuario }),
              p.empresa ? el('span', { className: 'usr-badge usr-badge-empresa', textContent: p.empresa }) : null
            ),
            el(
              'div',
              { className: 'usr-badges' },
              el('span', { className: 'usr-badge usr-badge-admin', textContent: 'Administrador Principal' }),
              el('span', { className: 'usr-badge usr-badge-on', textContent: 'Activo' })
            )
          ),
          el(
            'div',
            { className: 'usr-contacto' },
            p.correo ? el('span', { className: 'vig-chip-destino vig-chip-mail', textContent: '✉️ ' + p.correo }) : null,
            p.whatsapp ? el('span', { className: 'vig-chip-destino vig-chip-wa', textContent: '📱 ' + p.whatsapp }) : null,
            !p.correo && !p.whatsapp ? el('span', { className: 'hint', textContent: 'Sin correo ni WhatsApp configurados para alertas de Trámites' }) : null
          ),
          el('p', { className: 'usr-permisos-txt', textContent: 'Accesos: Todos los apartados (cuenta maestra)' }),
          el(
            'div',
            { className: 'vig-acciones', style: 'margin:0' },
            el('button', {
              type: 'button',
              className: 'secondary',
              textContent: '✏️ Editar datos y contraseña',
              onclick: () => abrirEdicionPrincipal(true)
            })
          )
        )
      );
    }
    if (!usuarios.length && !principalActual) {
      listaEl.replaceChildren(el('p', { className: 'hint', textContent: 'Aún no hay usuarios de equipo registrados. Crea el primero en el formulario de al lado.' }));
      return;
    }
    for (const u of usuarios) {
      const modulos = (u.permisos || [])
        .filter((p) => p !== 'inicio')
        .map((p) => ETIQUETAS[p] || p);
      tarjetas.push(el('article', { className: 'usr-card' + (u.activo === false ? ' usr-inactivo' : '') },
        el('div', { className: 'usr-card-head' },
          el('div', {},
            el('strong', { textContent: u.nombre }),
            el('span', { className: 'usr-username', textContent: '@' + u.usuario }),
            u.empresa ? el('span', { className: 'usr-badge usr-badge-empresa', textContent: u.empresa }) : null
          ),
          el('div', { className: 'usr-badges' },
            el('span', { className: 'usr-badge ' + (u.rol === 'admin' ? 'usr-badge-admin' : 'usr-badge-equipo'), textContent: u.rol === 'admin' ? 'Administrador' : 'Equipo' }),
            el('span', { className: 'usr-badge ' + (u.activo === false ? 'usr-badge-off' : 'usr-badge-on'), textContent: u.activo === false ? 'Pausado' : 'Activo' })
          )
        ),
        el('div', { className: 'usr-contacto' },
          u.correo ? el('span', { className: 'vig-chip-destino vig-chip-mail', textContent: '✉️ ' + u.correo }) : null,
          u.whatsapp ? el('span', { className: 'vig-chip-destino vig-chip-wa', textContent: '📱 ' + u.whatsapp }) : null
        ),
        el('p', { className: 'usr-permisos-txt', textContent: 'Accesos: ' + (u.rol === 'admin' ? 'Todos los apartados' : (modulos.join(', ') || 'Solo Inicio')) }),
        el('div', { className: 'vig-acciones' },
          el('button', { type: 'button', className: 'secondary', textContent: '✏️ Editar', onclick: () => abrirEdicion(u) }),
          el('button', {
            type: 'button',
            className: 'secondary',
            textContent: u.activo === false ? '▶ Activar' : '⏸ Pausar',
            onclick: async () => {
              try {
                await pedir('/api/usuarios/' + u.id, { method: 'PUT', body: JSON.stringify({ activo: u.activo === false }) });
                aviso('Usuario actualizado.');
                await cargar();
              } catch (e) { aviso(e.message); }
            }
          }),
          el('button', {
            type: 'button',
            className: 'secondary vig-btn-peligro',
            textContent: '🗑 Eliminar',
            onclick: async () => {
              if (!confirm('¿Eliminar a «' + u.nombre + '»?')) return;
              try {
                await pedir('/api/usuarios/' + u.id, { method: 'DELETE' });
                if (editandoId === u.id) limpiarFormulario();
                aviso('Usuario eliminado.');
                await cargar();
              } catch (e) { aviso(e.message); }
            }
          })
        )
      ));
    }
    listaEl.replaceChildren(...tarjetas);
  }

  async function cargar() {
    try {
      const data = await pedir('/api/usuarios');
      principalActual = data.principal || null;
      if (principalEl && data.principal) {
        const p = data.principal;
        const contacto = [p.correo, p.whatsapp].filter(Boolean).join(' · ');
        principalEl.textContent = 'Administrador principal activo: @' + p.usuario + (contacto ? ' (' + contacto + ')' : ' — sin correo/WhatsApp para alertas aún.');
      }
      renderLista(data.usuarios || []);
      document.dispatchEvent(new CustomEvent('quillum:usuarios-actualizados'));
    } catch {
      listaEl.replaceChildren();
    }
  }

  const principalForm = $('usr-principal-form');
  function abrirEdicionPrincipal(forzarAbrir = true) {
    if (!principalForm || !principalActual) return;
    principalForm.hidden = forzarAbrir ? false : !principalForm.hidden;
    if (!principalForm.hidden) {
      principalForm.nombre.value = principalActual.nombre || 'Administrador Principal';
      asegurarOpcionEmpresa(principalForm.empresa, principalActual.empresa || 'QUILLUM · Dirección / Admin');
      principalForm.empresa.value = principalActual.empresa || 'QUILLUM · Dirección / Admin';
      principalForm.correo.value = principalActual.correo || '';
      principalForm.whatsapp.value = principalActual.whatsapp || '';
      if (principalForm.password) principalForm.password.value = '';
      principalForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  $('usr-principal-btn')?.addEventListener('click', () => abrirEdicionPrincipal(false));
  $('usr-principal-cancelar')?.addEventListener('click', () => {
    if (principalForm) principalForm.hidden = true;
  });
  $('usr-principal-gen-pass')?.addEventListener('click', () => {
    if (!principalForm?.password) return;
    const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let pass = '';
    for (let i = 0; i < 10; i++) pass += chars.charAt(Math.floor(Math.random() * chars.length));
    principalForm.password.value = pass;
  });
  principalForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    aviso('Guardando cambios del administrador…');
    try {
      const body = {
        nombre: principalForm.nombre.value,
        empresa: principalForm.empresa.value,
        correo: principalForm.correo.value,
        whatsapp: principalForm.whatsapp.value
      };
      if (principalForm.password && principalForm.password.value.trim() !== '') {
        body.password = principalForm.password.value;
      }
      await pedir('/api/usuarios/principal', {
        method: 'PUT',
        body: JSON.stringify(body)
      });
      principalForm.hidden = true;
      aviso('Datos del administrador guardados. Ya aparece disponible en Trámites.');
      await cargar();
    } catch (err) {
      aviso(err.message);
    }
  });

  $('usr-gen-pass')?.addEventListener('click', () => {
    const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let pass = '';
    for (let i = 0; i < 10; i++) pass += chars.charAt(Math.floor(Math.random() * chars.length));
    form.password.value = pass;
  });

  $('usr-todos')?.addEventListener('click', () => {
    marcarPermisos(['gastos-medicos', 'retiro', 'ppr', 'educacion', 'trasciende', 'total', 'hombre-clave', 'autos', 'tramites', 'usuarios', 'app-emision', 'app-expedientes', 'app-cotizar', 'app-hospitales', 'app-notificaciones']);
  });
  $('usr-solo-cotizadores')?.addEventListener('click', () => {
    marcarPermisos(['gastos-medicos', 'retiro', 'ppr', 'trasciende', 'total', 'hombre-clave', 'autos']);
  });
  $('usr-solo-tramites')?.addEventListener('click', () => {
    marcarPermisos(['tramites']);
  });

  form.rol?.addEventListener('change', actualizarEstadoRol);
  $('usr-cancelar')?.addEventListener('click', limpiarFormulario);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    aviso('Guardando…');
    const permisos = ['inicio', ...[...form.querySelectorAll('[name=permisos]:checked')].map((c) => c.value)];
    const body = {
      nombre: form.nombre.value,
      usuario: form.usuario.value,
      empresa: form.empresa.value,
      rol: form.rol.value,
      correo: form.correo.value,
      whatsapp: form.whatsapp.value,
      permisos,
      appPushRules: leerAppPushRules(),
      activo: form.activo.checked
    };
    if (form.password.value.trim() !== '') body.password = form.password.value;
    try {
      if (editandoId) {
        await pedir('/api/usuarios/' + editandoId, { method: 'PUT', body: JSON.stringify(body) });
        aviso('Usuario actualizado correctamente.');
      } else {
        await pedir('/api/usuarios', { method: 'POST', body: JSON.stringify(body) });
        aviso('Usuario creado correctamente.');
      }
      limpiarFormulario();
      await cargar();
    } catch (err) {
      aviso(err.message);
    }
  });

  limpiarFormulario();
  cargar();
})();
