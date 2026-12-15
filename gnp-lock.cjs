// Cola única global para serializar las sesiones de Playwright contra GNP
// (cotizador, trámites, vigilancias y consulta manual) y evitar inicios de sesión simultáneos.
let cola = Promise.resolve();

async function adquirirTurnoGnp() {
  let liberar;
  const turno = new Promise((resolve) => {
    liberar = resolve;
  });
  const previo = cola;
  cola = previo.then(() => turno, () => turno);
  await previo;
  let liberado = false;
  return () => {
    if (!liberado) {
      liberado = true;
      liberar();
    }
  };
}

async function conTurnoGnp(fn) {
  const liberar = await adquirirTurnoGnp();
  try {
    return await fn();
  } finally {
    liberar();
  }
}

module.exports = { adquirirTurnoGnp, conTurnoGnp };

