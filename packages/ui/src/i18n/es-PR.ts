/**
 * Spanish (Puerto Rico) copy for the public shell.
 * Brand name lives in apps/web `constants/companyInfo.ts`; do not hardcode it here.
 */
export const esPR = {
  nav: {
    home: 'Inicio',
    gigs: 'Gigs',
    about: 'Sobre nosotros',
    login: 'Iniciar sesión',
    openMenu: 'Abrir menú',
    closeMenu: 'Cerrar menú',
  },
  home: {
    metaTitle: 'Inicio',
    metaDescription:
      'Turnos, personal y gigs para restaurantes en Puerto Rico.',
    eyebrow: 'Para restaurantes en Puerto Rico',
    title: 'Turnos, personal y gigs para tu restaurante',
    subtitle:
      'Programa a tu equipo, publica turnos abiertos y contrata trabajadores por turno. Los trabajadores ven la tarifa por hora y la política de propinas antes de aceptar.',
    ctaPrimary: 'Iniciar sesión',
    ctaSecondary: 'Sobre nosotros',
    featuresTitle: 'Todo lo que necesitas para programar tu personal',
    features: {
      scheduleTitle: 'Horario del personal',
      scheduleBody:
        'Crea y administra el horario de tu restaurante en un solo calendario.',
      shiftsTitle: 'Turnos abiertos',
      shiftsBody:
        'Publica los turnos que necesitas cubrir y recibe candidatos al instante.',
      gigsTitle: 'Gigs por turno',
      gigsBody:
        'Contrata trabajadores por turno (gigs) sin compromisos a largo plazo.',
      availabilityTitle: 'Disponibilidad compartida',
      availabilityBody:
        'Los trabajadores comparten su disponibilidad y encuentran gigs que les convienen.',
    },
    tipsTitle: 'Propinas transparentes',
    tipsBody:
      'Cada turno indica la política de propinas antes de aceptar. Las propinas se manejan fuera de la aplicación.',
    tipPolicies: {
      pozoComun: {
        name: 'Pozo común',
        body: 'Las propinas se reparten entre el equipo del turno.',
      },
      individuales: {
        name: 'Propinas individuales',
        body: 'Cada trabajador conserva sus propias propinas.',
      },
      sinPropinas: {
        name: 'Sin propinas',
        body: 'El turno no incluye propinas.',
      },
    },
  },
  about: {
    metaTitle: 'Sobre nosotros',
    metaDescription:
      'Conoce la plataforma de turnos y gigs para restaurantes en Puerto Rico.',
    title: 'Sobre nosotros',
    subtitle: 'Hecho para restaurantes y trabajadores de Puerto Rico.',
    missionTitle: 'Nuestra misión',
    missionBody:
      'Queremos que los restaurantes de Puerto Rico programen a su personal con menos tiempo perdido, y que los trabajadores encuentren turnos justos y con información clara antes de aceptar.',
    howTitle: 'Cómo funciona',
    steps: {
      one: 'El restaurante programa su horario y publica los turnos abiertos.',
      two: 'Los trabajadores comparten su disponibilidad y ven la tarifa por hora y la política de propinas.',
      three: 'Se acepta el turno o el gig y el trabajo se coordina en la aplicación.',
    },
  },
  footer: {
    terms: 'Términos',
    privacy: 'Privacidad',
    rights: 'Todos los derechos reservados.',
  },
  auth: {
    metaTitle: 'Iniciar sesión',
    title: 'Inicia sesión',
    subtitle: 'Continúa a tu cuenta de MeseroPR.',
    or: 'o',
    google: {
      cta: 'Continuar con Google',
      pending: 'Conectando con Google…',
    },
    phone: {
      sectionTitle: 'Iniciar sesión con teléfono',
      label: 'Número de teléfono',
      helper: 'Solo números de Puerto Rico y EE. UU. (+1)',
      invalid: 'Ingresa un número válido de Puerto Rico o EE. UU. (+1).',
      send: 'Enviar código',
      sending: 'Enviando código…',
      codeSent: (maskedPhone: string) => `Enviamos un código a ${maskedPhone}`,
      codeLabel: 'Código de 6 dígitos',
      codeInvalid: 'Ingresa el código de 6 dígitos que recibiste.',
      verify: 'Verificar',
      verifying: 'Verificando…',
      changeNumber: 'Cambiar número',
      resend: 'Reenviar código',
      resendIn: (seconds: number) => `Reenviar código en ${seconds} s`,
    },
    errors: {
      google: 'No pudimos iniciar sesión con Google. Intenta de nuevo.',
      rateLimited: 'Demasiados intentos. Intenta más tarde.',
      invalidCode: 'Código incorrecto o vencido.',
      generic: 'No pudimos completar la solicitud. Intenta de nuevo.',
    },
  },
  owner: {
    nav: {
      restaurants: 'Mis restaurantes',
    },
    errors: {
      forbidden: 'No tienes permiso para realizar esta acción.',
      signInRequired: 'Inicia sesión para continuar.',
      invalid: 'Revisa los campos marcados e intenta de nuevo.',
      generic: 'No pudimos completar la solicitud. Intenta de nuevo.',
      inviteNotFound: 'La invitación no existe o ya no está abierta.',
    },
    validation: {
      name: 'El nombre debe tener entre 2 y 120 caracteres.',
      townCode: 'Selecciona un municipio válido.',
      addressLine: 'La dirección no puede exceder 200 caracteres.',
      description: 'La descripción no puede exceder 1000 caracteres.',
      tipPolicy: 'Selecciona una política de propinas válida.',
      tipNote: 'La nota de propinas no puede exceder 280 caracteres.',
      role: 'Selecciona un rol válido.',
    },
    restaurants: {
      title: 'Mis restaurantes',
      subtitle: 'Restaurantes donde eres dueño.',
      empty: 'Todavía no tienes restaurantes.',
      create: 'Crear restaurante',
      createTitle: 'Crear restaurante',
      settings: 'Configuración',
      invites: 'Invitaciones',
    },
    form: {
      nameLabel: 'Nombre del restaurante',
      townLabel: 'Municipio',
      townPlaceholder: 'Selecciona un municipio',
      addressLabel: 'Dirección (privada)',
      addressHelper: 'Solo la ven el dueño y el equipo. No se muestra públicamente.',
      descriptionLabel: 'Descripción',
      tipPolicyLabel: 'Política de propinas',
      tipPolicyHelper: 'Las propinas se manejan directamente en el restaurante, fuera de la app.',
      tipNoteLabel: 'Nota sobre propinas (pública)',
      tipNoteHelper: 'Máximo 280 caracteres. Se muestra a los trabajadores.',
      isListedLabel: 'Publicar en el tablero de gigs',
      createSubmit: 'Crear restaurante',
      saveSubmit: 'Guardar cambios',
      submitting: 'Guardando…',
      saved: 'Cambios guardados.',
    },
    preview: {
      title: 'Así lo verán los trabajadores',
    },
    settingsTitle: 'Configuración',
    invites: {
      title: 'Invitaciones',
      createTitle: 'Crear invitación',
      roleLabel: 'Rol',
      roles: {
        STAFF: 'Personal',
        MANAGER: 'Gerente',
      },
      create: 'Crear invitación',
      creating: 'Creando…',
      created: 'Invitación creada. Copia el enlace ahora: no se volverá a mostrar.',
      copy: 'Copiar enlace',
      copied: 'Enlace copiado.',
      revoke: 'Revocar',
      revoking: 'Revocando…',
      empty: 'Todavía no hay invitaciones.',
      columns: {
        role: 'Rol',
        status: 'Estado',
        expires: 'Vence',
      },
      statuses: {
        OPEN: 'Abierta',
        ACCEPTED: 'Aceptada',
        EXPIRED: 'Vencida',
        REVOKED: 'Revocada',
      },
    },
  },
  common: {
    skipToContent: 'Saltar al contenido',
    perHour: 'por hora',
  },
  errors: {
    notFoundTitle: 'Página no encontrada',
    notFoundBody: 'La página que buscas no existe o se movió.',
    genericTitle: 'Algo salió mal',
    genericBody: 'Intenta de nuevo más tarde.',
  },
} as const;

export type Dictionary = typeof esPR;
