import type { Metadata } from "next";
import { hostedOnly } from "../hosted-only";

export const metadata: Metadata = { title: "Terms · HeatmapSEO" };

export default function TermsPage() {
  hostedOnly();
  return (
    <>
      <h1>Terms of service</h1>
      <p>Last updated December 2, 2026.</p>
      <p>
        These terms cover your use of HeatmapSEO (app.heatmapseo.com), run by Bold Slate LLC (&ldquo;we&rdquo;). By creating an account you agree to them.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>Keep your login safe. You are responsible for what happens in your workspace, including what team members do.</li>
        <li>Give a real email address. One free trial per person or business.</li>
      </ul>

      <h2>Plans and billing</h2>
      <ul>
        <li>The free plan includes a small number of scans on our data. Paid plans are billed through Stripe at the price shown when you buy.</li>
        <li>Paid plans include a number of scans each month on our data. Included scans reset on the 1st of each month (UTC) and don&rsquo;t roll over. Bigger grids count as more than one scan, as shown in the app.</li>
        <li>Subscriptions renew until you cancel. You can cancel at any time and keep access until the end of the period you paid for.</li>
        <li>&ldquo;Unlimited&rdquo; scans, on plans that offer them, use your own DataForSEO key and are subject to fair use. You pay DataForSEO directly for what your key uses.</li>
      </ul>

      <h2>Acceptable use</h2>
      <p>Don&rsquo;t use HeatmapSEO to break the law, to abuse or overload the service or our providers, or to resell access to the hosted app without our permission.</p>

      <h2>Your data</h2>
      <p>
        What you put in stays yours. We use it only to run the service, as described in our <a href="/privacy">privacy policy</a>.
      </p>

      <h2>No guarantees</h2>
      <p>
        Rankings come from third-party search data and can differ from what a person sees on Google. The service is provided &ldquo;as is&rdquo;. To the extent the law
        allows, our total liability is limited to what you paid us in the 12 months before the claim.
      </p>

      <h2>Changes and ending</h2>
      <p>We may update these terms and will note the date above. We may suspend accounts that break them. You can stop using the service and delete your account at any time.</p>

      <h2>Contact</h2>
      <p>
        <a href="mailto:hello@heatmapseo.com">hello@heatmapseo.com</a>
      </p>
    </>
  );
}
