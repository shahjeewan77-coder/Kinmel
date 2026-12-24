import React from 'react';

export default function PrivacyPolicyPage({ onBack }) {
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-5">
          <button type="button" onClick={onBack} className="text-sm font-bold text-orange-700 transition hover:text-orange-800">
            &larr; Back to Kinmel
          </button>
          <div className="text-sm font-black">Kinmel Nepal</div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-10 md:py-14">
        <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm md:p-10">
          <h1 className="text-3xl font-black tracking-tight md:text-4xl">Privacy Policy</h1>
          <p className="mt-2 text-sm font-medium text-slate-500">Effective Date: December 2026</p>
          <div className="mt-8 space-y-8 text-sm leading-7 text-slate-700 md:text-base">
            <p>
              Kinmel Nepal (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;) operates the online marketplace at{' '}
              <a className="font-semibold text-orange-700 underline" href="https://kenmeal.com">https://kenmeal.com</a>.
              This Privacy Policy explains how we collect, use, and protect your personal information when you use our platform.
            </p>
            <section>
              <h2 className="text-xl font-bold text-slate-900">1. Information We Collect</h2>
              <p className="mt-2">When you sign in using Google Login (powered by Supabase) or use our marketplace, we may collect:</p>
              <ul className="mt-3 list-disc space-y-2 pl-6">
                <li><strong>Account Information:</strong> Your name, email address, and profile picture from your Google account.</li>
                <li><strong>Contact Information:</strong> Your phone number and location details that you voluntarily provide when posting a listing or contacting a seller or buyer.</li>
                <li><strong>Listing &amp; Usage Data:</strong> Information, photos, and descriptions included in the ads you post on Kinmel Nepal.</li>
              </ul>
            </section>
            <section>
              <h2 className="text-xl font-bold text-slate-900">2. How We Use Your Information</h2>
              <p className="mt-2">We use your information to:</p>
              <ul className="mt-3 list-disc space-y-2 pl-6">
                <li>Authenticate your account and keep your login secure.</li>
                <li>Display your listings and allow buyers and sellers to communicate.</li>
                <li>Prevent fraud, spam, and unauthorized activity.</li>
                <li>Provide customer support and notify you about important account updates.</li>
              </ul>
              <p className="mt-3 font-semibold text-slate-900">We do not sell, rent, or trade your personal information to third parties.</p>
            </section>
            <section>
              <h2 className="text-xl font-bold text-slate-900">3. Data Storage &amp; Security</h2>
              <p className="mt-2">Your data is securely stored and managed using Supabase authentication and database services, along with industry-standard HTTPS encryption.</p>
            </section>
            <section>
              <h2 className="text-xl font-bold text-slate-900">4. Data Deletion &amp; Your Rights</h2>
              <p className="mt-2">You may access, update, or delete your personal information and listings at any time. To request complete deletion of your account and associated data, email:</p>
              <p className="mt-3">
                <strong>Email:</strong>{' '}
                <a className="font-semibold text-orange-700 underline" href="mailto:shahjeewan77@gmail.com">shahjeewan77@gmail.com</a>
                <br />
                <strong>Subject:</strong> Data Deletion Request - Kinmel Nepal
              </p>
              <p className="mt-3">We will review and process your request and remove your data from our active systems within a reasonable timeframe.</p>
            </section>
            <section>
              <h2 className="text-xl font-bold text-slate-900">5. Contact Us</h2>
              <p className="mt-2">
                If you have questions about this Privacy Policy, contact us at{' '}
                <a className="font-semibold text-orange-700 underline" href="mailto:shahjeewan77@gmail.com">shahjeewan77@gmail.com</a>.
              </p>
            </section>
          </div>
        </article>
      </main>
      <footer className="border-t bg-white py-5 text-center text-xs text-slate-500">&copy; 2026 Kinmel Nepal</footer>
    </div>
  );
}
