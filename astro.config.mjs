import { defineConfig } from 'astro/config';
import react from "@astrojs/react";
import node from '@astrojs/node';


import tailwindcss from "@tailwindcss/vite";


import netlify from "@astrojs/netlify";


// https://astro.build/config
export default defineConfig({
  integrations: [react()],
  output: "server",
  site:'http://10.74.30.153:8000',

  vite: {
    assetsInclude: ['**/*.riv'],
    plugins: [tailwindcss()],
  },

  adapter: node({mode: 'standalone'}),
});