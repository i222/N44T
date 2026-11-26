import react from '@vitejs/plugin-react'
import path from 'node:path'
import { defineConfig } from 'vite'

const host = process.env.TAURI_DEV_HOST

export default defineConfig({
	plugins: [react()],
	resolve: {
		alias: {
			'n44-ui-core': path.resolve(__dirname, 'n44-ui-core/src'),
			'n44-ui-fluent': path.resolve(__dirname, 'n44-ui-fluent/src'),
			'n44-ui-mui': path.resolve(__dirname, 'n44-ui-mui/src'),
		},
	},
	clearScreen: false,
	server: {
		port: 1420,
		strictPort: true,
		host: host || false,
		hmr: host
			? {
				protocol: 'ws',
				host,
				port: 1421,
			}
			: undefined,
		watch: {
			ignored: ['**/n44-app/**', '**/target/**'],
		},
	},
	envPrefix: ['VITE_', 'TAURI_'],
	build: {
		target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari13',
		minify: !process.env.TAURI_ENV_DEBUG ? 'esbuild' : false,
		sourcemap: !!process.env.TAURI_ENV_DEBUG,
	},
})
