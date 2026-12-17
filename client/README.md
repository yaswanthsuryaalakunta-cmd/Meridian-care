# Meridian Care client

React, TypeScript and Vite frontend for the Meridian Care hospital portal. The development server runs on port `5173` and proxies `/api` requests to `http://127.0.0.1:5000`.

```powershell
Set-Location 'C:\Users\Dell\Meridian-care\client'
npm install
npm run dev
npm run lint
npm run build
```

The API base path and proxy are configured in `vite.config.ts`. The backend stores the JWT in an HttpOnly cookie so a valid session survives page refreshes; the client does not persist access tokens or hospital data in browser storage.
