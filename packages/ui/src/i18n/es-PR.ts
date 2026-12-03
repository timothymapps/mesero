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
