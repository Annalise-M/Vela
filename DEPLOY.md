# Vela Deployment Guide

## Prerequisites
- GitHub repo with Vela code pushed
- Railway account (https://railway.app)
- Netlify account (https://netlify.com)

---

## Part E: Railway Backend Deployment

### 1. Create Railway project
1. Go to https://railway.app/new
2. Select "Deploy from GitHub repo"
3. Connect your Vela repository
4. Set the **root directory** to `server`

### 2. Add PostgreSQL
1. In your Railway project, click **+ New** → **Database** → **PostgreSQL**
2. Railway auto-sets `DATABASE_URL` for your service

### 3. Set environment variables
In your Railway service settings, add:
```
ANTHROPIC_API_KEY=<your key>
ETSY_API_KEY=<your key>
ETSY_SHARED_SECRET=<your secret>
ETSY_SHOP_ID=<your shop id>
CLIENT_URL=https://<your-netlify-site>.netlify.app
SERVER_URL=https://<your-railway-service>.up.railway.app
NODE_ENV=production
```

### 4. Deploy settings
- **Build command**: `npm install`
- **Start command**: `npm start`
- Railway auto-detects the PORT env var

### 5. Verify
Once deployed, visit `https://<your-service>.up.railway.app/api/health` — you should see:
```json
{"status":"Vela is running","version":"0.1.0"}
```

---

## Part F: Netlify Frontend Deployment

### 1. Create Netlify site
1. Go to https://app.netlify.com/start
2. Connect your GitHub repo
3. Set:
   - **Base directory**: `client`
   - **Build command**: `npm run build`
   - **Publish directory**: `client/dist`

### 2. Set environment variables
In Netlify site settings → Environment variables:
```
VITE_API_URL=https://<your-railway-service>.up.railway.app/api
```

### 3. SPA routing
The `client/public/_redirects` file is already configured to handle client-side routing:
```
/*    /index.html   200
```

### 4. Deploy
Trigger a deploy from the Netlify dashboard or push to your main branch.

---

## Part G: Post-Deployment Checklist

### CORS
Ensure `CLIENT_URL` on Railway matches your Netlify domain exactly (including `https://`).

### Etsy OAuth Callback
1. Go to https://www.etsy.com/developers/your-apps
2. Update your app's callback URL to:
   ```
   https://<your-railway-service>.up.railway.app/api/auth/etsy/callback
   ```

### Verify end-to-end
1. Visit your Netlify URL
2. Navigate to Settings — should load without errors
3. Navigate to Tracking — should show shop pulse data
4. Try connecting Etsy (Connect page)
5. Generate a brief from the Dashboard

### Troubleshooting
- **CORS errors**: Double-check `CLIENT_URL` env var on Railway matches your Netlify domain
- **OAuth redirect mismatch**: Ensure the Etsy app callback URL matches `SERVER_URL/api/auth/etsy/callback`
- **Database errors**: Check Railway logs; ensure PostgreSQL addon is provisioned and `DATABASE_URL` is set
- **502 on brief generation**: Check `ANTHROPIC_API_KEY` is set correctly
