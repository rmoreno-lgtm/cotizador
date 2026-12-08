const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { crearApp } = require('../server.cjs');

test('usuarios y equipos: creación, login, permisos por apartado y contactos vinculados a trámites', async () => {
  const dir = await fs.mkdtemp('/tmp/usuarios-test-');
  const secreto = 'secreto-de-prueba-muy-largo-para-usuarios-1234';
  const password = 'clave-maestra-super-segura-99';
  const { app } = await crearApp({
    env: { APP_SECRET: secreto, APP_USERNAME: 'quillum', APP_PASSWORD: password, DATA_DIR: dir }
  });
  const s = app.listen(0, '127.0.0.1');
  await new Promise((r) => s.once('listening', r));
  const base = 'http://127.0.0.1:' + s.address().port;
  const adminHeaders = { Authorization: 'Bearer ' + secreto, 'Content-Type': 'application/json' };

  try {
    // 1. Crear usuario de equipo con WhatsApp de 10 dígitos y permisos limitados
    const crearRes = await fetch(base + '/api/usuarios', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        usuario: 'paola.ravelo',
        nombre: 'Paola Ravelo',
        empresa: 'QUILLUM Vida',
        correo: 'paola@quillum.com.mx',
        whatsapp: '8180202414',
        password: 'claveEquipo123',
        rol: 'equipo',
        permisos: ['tramites', 'retiro']
      })
    });
    assert.equal(crearRes.status, 201);
    const { usuario: creado } = await crearRes.json();
    assert.equal(creado.whatsapp, '5218180202414');
    assert.deepEqual(creado.permisos.sort(), ['inicio', 'retiro', 'tramites']);

    // 2. Iniciar sesión con el usuario recién creado
    const loginRes = await fetch(base + '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ usuario: 'paola.ravelo', clave: 'claveEquipo123' }),
      redirect: 'manual'
    });
    assert.equal(loginRes.status, 302);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    // 3. Verificar /api/sesion y protección de /api/usuarios
    const sesionRes = await fetch(base + '/api/sesion', { headers: { Cookie: cookie } });
    assert.equal(sesionRes.status, 200);
    const sesion = await sesionRes.json();
    assert.equal(sesion.usuario, 'paola.ravelo');
    assert.equal(sesion.nombre, 'Paola Ravelo');
    assert.equal(sesion.rol, 'equipo');
    assert.ok(!sesion.permisos.includes('usuarios'));

    assert.equal((await fetch(base + '/api/usuarios', { headers: { Cookie: cookie } })).status, 403);

    // 4. Verificar que Trámites recibe el contacto vinculado
    const contactosRes = await fetch(base + '/api/equipo-contactos', { headers: { Cookie: cookie } });
    assert.equal(contactosRes.status, 200);
    const { contactos } = await contactosRes.json();
    assert.equal(contactos.length, 1);
    assert.equal(contactos[0].nombre, 'Paola Ravelo');
    assert.equal(contactos[0].whatsapp, '5218180202414');

    // 5. Pausar usuario invalida su sesión inmediatamente
    const pausarRes = await fetch(base + '/api/usuarios/' + creado.id, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({ activo: false })
    });
    assert.equal(pausarRes.status, 200);
    assert.equal((await fetch(base + '/api/sesion', { headers: { Cookie: cookie } })).status, 401);
  } finally {
    s.close();
  }
});
