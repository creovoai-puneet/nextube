export type Lang = 'en' | 'hi' | 'es';

export const DICT: Record<Lang, Record<string, string>> = {
  en: {
    home: 'Home', trending: 'Trending', shorts: 'Shorts', library: 'Library',
    studio: 'Creator Studio', advertiser: 'Advertiser Portal', premium: 'Premium',
    admin: 'Owner Admin', about: 'About', contact: 'Contact / Unsubscribe', legal: 'Legal Policies',
    signin: 'Sign In', signout: 'Sign Out', search: 'Search videos, channels, tags...',
    joinCreator: 'Join as Creator', heroTitle: 'Your Videos. Your World.',
    heroSub: 'Independent global video streaming, Shorts, Creator Studio, monetization, and AI tools — built under the Zero-Investment MVP Policy.',
  },
  hi: {
    home: 'होम', trending: 'ट्रेंडिंग', shorts: 'शॉर्ट्स', library: 'लाइब्रेरी',
    studio: 'क्रिएटर स्टूडियो', advertiser: 'विज्ञापन पोर्टल', premium: 'प्रीमियम',
    admin: 'ओनर एडमिन', about: 'हमारे बारे में', contact: 'संपर्क / अनसब्सक्राइब', legal: 'कानूनी नीतियां',
    signin: 'साइन इन', signout: 'साइन आउट', search: 'वीडियो, चैनल, टैग खोजें...',
    joinCreator: 'क्रिएटर बनें', heroTitle: 'आपके वीडियो। आपकी दुनिया।',
    heroSub: 'ग्लोबल वीडियो स्ट्रीमिंग, शॉर्ट्स, क्रिएटर स्टूडियो, मोनेटाइज़ेशन और AI टूल्स — जीरो-इन्वेस्टमेंट MVP नीति पर निर्मित।',
  },
  es: {
    home: 'Inicio', trending: 'Tendencias', shorts: 'Shorts', library: 'Biblioteca',
    studio: 'Estudio Creador', advertiser: 'Portal Anunciantes', premium: 'Premium',
    admin: 'Panel Propietario', about: 'Acerca de', contact: 'Contacto / Baja', legal: 'Políticas Legales',
    signin: 'Iniciar Sesión', signout: 'Salir', search: 'Buscar videos, canales, etiquetas...',
    joinCreator: 'Únete como Creador', heroTitle: 'Tus Videos. Tu Mundo.',
    heroSub: 'Streaming global independiente, Shorts, Estudio de Creadores, monetización e IA bajo política de inversión cero.',
  },
};
