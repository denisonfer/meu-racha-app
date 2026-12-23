/**
 * Trava síncrona de envio: dois toques no mesmo quadro ainda leem o estado
 * velho da tela. Guarde com useState(createActionLock).
 */
export function createActionLock() {
  let isHeld = false;
  return {
    acquire: () => {
      if (isHeld) return false;
      isHeld = true;
      return true;
    },
    release: () => {
      isHeld = false;
    },
  };
}
