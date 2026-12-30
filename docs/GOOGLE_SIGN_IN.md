# Turning on Google sign-in

The Google button stays hidden until both settings in step 4 exist. Email and password sign-in work either way.

1. Open https://console.cloud.google.com/auth/overview, sign in, and create a project named WeddingHub if asked.
2. Choose **Get started**. App name: `WeddingHub`. Support email: yours. Audience: **External**. Contact: your email. Then choose **Create**.
3. Open **Clients**, then **Create client**. Application type: **Web application**. Under **Authorized redirect URIs**, add every address the website uses, exactly:
   - `https://weddinghub-bb.vercel.app/google-callback`
   - `https://weddinghub.onrender.com/google-callback` (only if the Render address is used)
   - `http://localhost:8080/google-callback` (only for testing on your own computer)

   Choose **Create** and copy the client ID and client secret. Google shows the secret only once.
4. In the hosting settings, under Environment Variables, add these and redeploy:
   - `WEDDINGHUB_GOOGLE_CLIENT_ID`
   - `WEDDINGHUB_GOOGLE_CLIENT_SECRET`
5. In Google, open **Audience** and choose **Publish app**, so anyone can use it.

Keep the secret private: never put it in the code, in GitHub or in a chat message. Google changes can take from five minutes to a few hours to work.

If Google shows `redirect_uri_mismatch`, the address in step 3 does not match the website address exactly.
If you add your own domain later, add its `/google-callback` address in step 3 as well.

## How it works

- `backend/api/google.go` exchanges Google's one-time code (authorization code flow with PKCE) and checks the identity.
- A new visitor chooses couple or planner. An existing password account must enter its password once before Google is connected, because sign-up does not verify email addresses.
- Google accounts have no password until the owner sets one with "Forgot password".
