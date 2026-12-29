import type { Metadata } from "next";
import { hostedOnly } from "../hosted-only";

export const metadata: Metadata = { title: "Privacy · HeatmapSEO" };

export default function PrivacyPage() {
  hostedOnly();
  return (
    <>
      <h1>Privacy policy</h1>
      <p>Last updated December 29, 2026.</p>
      <p>
        HeatmapSEO is run by Bold Slate LLC (&ldquo;we&rdquo;). This page explains what we collect when you use heatmapseo.com and app.heatmapseo.com, and what we do with it.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>Your account: name, email address and, if you sign in with Google, your Google profile name, email and picture. We never see your Google password.</li>
        <li>What you put in: businesses, keywords, locations, clients, branding and the scan results that come back.</li>
        <li>API keys you add, such as a DataForSEO key. These are stored encrypted and used only to run your scans.</li>
        <li>Billing: payments are handled by Stripe. We keep your plan and Stripe customer ID, never your card number.</li>
        <li>
          Site visits: Google Analytics counts visits to heatmapseo.com and our sign-up page. It records the pages you open, the site that sent you, your device and rough location, and whether you made an account. It uses cookies, except in the EEA (which includes the EU), the UK and Switzerland. It does not run inside your workspace, client portals or share links.
        </li>
        <li>
          On our public website and during sign-up, PostHog helps us see which visits lead to new accounts. We use a 30-minute cookie to connect page views, sign-up clicks and new accounts. We send the public page, referring domain, campaign tags, recognized AI browser, sign-up method and an internal account ID. We skip PostHog in the EEA, UK and Switzerland and when your browser sends Do Not Track or Global Privacy Control. We do not record your screen or track activity in workspaces, client portals or share links.
        </li>
        <li>Basic technical logs (IP address, browser, errors) to keep the service secure and working.</li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To run the service: sign you in, run scans, save results, send account emails (verification, password reset, invites).</li>
        <li>To bill you and to prevent abuse of the free plan.</li>
        <li>To see which pages bring people to HeatmapSEO.</li>
        <li>We do not sell your data, and we do not use it for advertising.</li>
      </ul>

      <h2>Who we share it with</h2>
      <p>Only the providers we use to run and measure the service:</p>
      <ul>
        <li>Cloudflare (hosting, database and email sending)</li>
        <li>DataForSEO (search data for your scans, sent with your key or ours)</li>
        <li>Google (sign-in, place lookups and Google Analytics)</li>
        <li>PostHog (website and sign-up analytics)</li>
        <li>Stripe (payments)</li>
      </ul>
      <p>Share links you create are public to anyone who has the link. You can delete them at any time.</p>

      <h2>Your choices</h2>
      <p>
        You can edit or delete your scans, clients and keys in the app. To delete your account and its data, email{" "}
        <a href="mailto:hello@heatmapseo.com">hello@heatmapseo.com</a> and we will do it within 30 days.
      </p>

      <p>
        To keep Google Analytics from counting your visits, block cookies for our sites or install{" "}
        <a href="https://tools.google.com/dlpage/gaoptout">Google&rsquo;s opt-out add-on</a>.
      </p>

      <h2>Google user data</h2>
      <p>
        If you sign in with Google, we only request your basic profile (name, email, picture) to create and sign in to your account. HeatmapSEO&rsquo;s use of
        information received from Google APIs adheres to the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.
      </p>

      <h2>Contact</h2>
      <p>
        Questions: <a href="mailto:hello@heatmapseo.com">hello@heatmapseo.com</a>
      </p>
    </>
  );
}
