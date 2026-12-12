import { getApiBase } from './edition';

const isProd = import.meta.env.PROD;

export const PORT_CONFIG = {
  express: {
    port: 3001,
    baseUrl: isProd ? '' : `http://localhost:3001`,
    description: "Express.js backend for Frontbase"
  },
  frontbase: {
    baseUrl: getApiBase(),
    description: "Frontbase API on the current origin"
  },
  frontend: {
    port: 5173,
    baseUrl: isProd ? window.location.origin : `http://localhost:5173`,
    description: "Vite development server for Frontbase frontend"
  }
};

// Helper functions for consistent port usage
export const getExpressBaseUrl = () => PORT_CONFIG.express.baseUrl;
export const getFrontendBaseUrl = () => PORT_CONFIG.frontend.baseUrl;

// For debugging - log current configuration (only when explicitly enabled)
export const logPortConfig = () => {
  if (localStorage.getItem('enablePortDebug') === 'true') {
    console.log("[PortConfig] Port Configuration (Single Source of Truth):");
    console.log(`   Express.js Backend: ${PORT_CONFIG.express.port}`);
    console.log('   Frontbase API on the current origin');
    console.log(`   Frontend Dev Server: ${PORT_CONFIG.frontend.port}`);
  }
};

// Export default for convenience
export default PORT_CONFIG;