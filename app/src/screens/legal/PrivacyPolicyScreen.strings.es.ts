import type { PrivacyPolicyStrings } from './PrivacyPolicyScreen.strings.en';

export const privacyPolicyEs: PrivacyPolicyStrings = {
  title: 'Política de privacidad',
  age: 'Debes tener 13 años o más para usar Infralert. La app no pregunta tu edad ni tu fecha de nacimiento.',
  sections: [
    {
      heading: 'Qué se recopila',
      paragraphs: [
        'Un reporte envía la categoría del peligro, el punto del mapa que confirmas, si ese punto es aproximado, las notas opcionales, un ID aleatorio y un enlace cuando marcas el mismo peligro. La hora se guarda cuando el reporte se guarda.',
        'Un voto envía el peligro y tu elección entre Sigue ahí, Reparado o No es un bache. Al iniciar sesión se crea una cuenta anónima. La app no pide tu nombre ni tu número de teléfono.',
        'Cuando eliges subir eventos conservados desde la revisión de un viaje, cada evento envía su hora, su lugar, la precisión del GPS, el rumbo, la velocidad, una traza corta de movimiento y la suposición del modelo de cámara con su confianza. La ruta completa, los clips de video y las fotos nunca se envían.',
        'Cuando eliges Compartir suavidad de la vía en la revisión de un viaje, la app envía una fila por cada celda del mapa que recorrió el viaje, de unos 1 km de lado. Una fila tiene el ID de cuenta anónima, un ID aleatorio de viaje, la posición de la celda, los metros recorridos en ella, el número de eventos conservados y cuántos de ellos fueron golpes fuertes. No se envían horas, orden de las celdas, puntos GPS ni muestras de movimiento.',
        'En este teléfono, Infralert puede guardar un borrador de reporte, los reportes no enviados, la sesión de inicio, una marca de guía terminada, tu tipo de vehículo, los viajes, los lugares de detección, las muestras de movimiento, los reportes de incidentes y clips de eventos cortos.',
      ],
    },
    {
      heading: 'Fotos',
      paragraphs: [
        'La pantalla de reporte no recopila fotos. Los reportes se envían sin ninguna foto adjunta. Las páginas públicas de peligros no incluyen fotos.',
        'Los fotogramas de la cámara se revisan en este teléfono y no se suben. Los clips de eventos se quedan en este teléfono y no se suben. Un reporte de incidente guardado después de un golpe fuerte conserva un fotograma de la cámara solo en este teléfono. Las fotos de vías de muestra incluidas con la app no se toman con tu cámara.',
        'Supabase mantiene un almacén privado de fotos. Esta app no sube fotos de reportes. Eliminar mis datos quita las fotos guardadas para tu cuenta.',
      ],
    },
    {
      heading: 'Ubicación',
      paragraphs: [
        'El mapa puede leer tu ubicación una vez para centrar la vista. Esa lectura no se guarda ni se sube. Un reporte sube solo el punto que confirmas.',
        'Durante un viaje, la ubicación se vigila para que una detección pueda conservar su lugar. Esos lugares se quedan en el viaje, en este teléfono, hasta que subes los eventos conservados. Solo se envía el punto de cada evento conservado. La ubicación no se sube como historial continuo.',
        'Las filas de suavidad de la vía son los únicos otros datos de ubicación que se envían. Cada una es una celda gruesa del mapa, como se describe en Qué se recopila. Las celdas de un viaje se guardan juntas bajo su ID aleatorio de viaje, como un conjunto sin orden y sin horas.',
      ],
    },
    {
      heading: 'Correo electrónico',
      paragraphs: [
        'Infralert no recopila ninguna dirección de correo electrónico. No escribes un correo para iniciar sesión. La cuenta es anónima.',
      ],
    },
    {
      heading: 'Adónde va',
      paragraphs: [
        'Los reportes, los votos y la cuenta anónima se guardan en Supabase. Las notas de los reportes quedan en tu cuenta. No se muestran en la página pública del peligro.',
        'El tipo de peligro y el lugar pueden aparecer en el mapa de la comunidad y en una descarga de la comunidad. Los viajes, las muestras de movimiento, los reportes de incidentes y los clips de eventos se quedan en este teléfono. Solo sale de él lo que eliges subir.',
        'Las filas de suavidad de la vía se guardan en Supabase. El mapa muestra una celda solo cuando al menos dos teléfonos han enviado filas para ella en los últimos 90 días, y entonces muestra solo los totales de esa celda, el número de teléfonos, los metros recorridos, el número de peligros y el número de golpes fuertes.',
        'Las teselas del mapa de la zona que ves se piden a OpenFreeMap. Si compartes un peligro, el enlace de la página va a la app que elijas.',
      ],
    },
    {
      heading: 'Cuánto tiempo se guarda',
      paragraphs: [
        'Los borradores, los reportes no enviados, tu tipo de vehículo, los viajes, los reportes de incidentes y los clips de eventos se quedan en este teléfono hasta que uses Eliminar mis datos o borres los datos del sitio. Borrar los datos del sitio no elimina los registros del servidor.',
        'Las filas de suavidad de la vía se quedan en Supabase hasta que uses Eliminar mis datos en Ajustes. El mapa ignora las filas que no se actualizaron en los últimos 90 días, pero no se eliminan automáticamente.',
        'Tus reportes y votos se quedan en Supabase hasta que uses Eliminar mis datos en Ajustes. Eliminar mis datos también quita las fotos del servidor y las filas de suavidad de la vía ligadas a tu cuenta, cierra tu sesión y recalcula los peligros que tocaste.',
        'Un bache o una grieta pendiente sale del mapa público después de 30 días sin un nuevo avistamiento. Un peligro marcado como Posiblemente reparado se archiva después de 14 días sin un nuevo avistamiento. Los peligros que no son baches ni grietas salen del mapa público después de 7 días sin un nuevo avistamiento. Esos cambios en el mapa no borran tu fila de reporte. Los registros de límite de uso se eliminan después de 1 día.',
      ],
    },
    {
      heading: 'Mapas y otros servicios',
      paragraphs: [
        'La búsqueda de lugares usa Photon de komoot. Recibe el texto de tu búsqueda. La lista de prioridades para cuadrillas envía a Photon los lugares de los peligros, no el tuyo, para mostrar los nombres de las vías. La lista también consulta a la API de Overpass, que mantiene la comunidad de OpenStreetMap, por escuelas y carriles bici en el área del mapa alrededor de los peligros, no por tu ubicación. Las indicaciones envían tu punto de salida y tu destino a un servidor de rutas Valhalla que mantiene la comunidad de OpenStreetMap. Al abrir un reporte de incidente, su lugar se envía a Photon para el nombre de la vía y a Open-Meteo para el clima de esa hora. Mientras Conducción o Indicaciones están abiertas, tu ubicación, redondeada a unos 11 m, se envía a Open-Meteo aproximadamente cada 15 minutos para revisar la lluvia. Infralert no guarda estas solicitudes en su propio servidor.',
        'Los mapas usan teselas de OpenFreeMap dibujadas con MapLibre. Un archivo descargado de peligros puede incluir un enlace de Google Maps para cada lugar. Al abrir ese enlace, las coordenadas se envían a Google Maps. La app está alojada en Vercel.',
      ],
    },
  ],
};
