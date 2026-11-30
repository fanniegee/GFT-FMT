# Trust Admin invitation delivery

The Founder invitation form saves the recipient's email, international WhatsApp number and assignment notes. It creates a private, single-use link valid for 48 hours. The recipient sets their own password. Notes become an assigned task after activation. Role deployment permissions still follow the existing Founder controls.

## Email

Uses the existing Resend connection: `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (an approved sender). The screen reports whether Resend accepted the message. Acceptance does not confirm inbox delivery. Check the Resend dashboard for delivery or rejection details.

## Automatic WhatsApp

Uses Twilio's approved WhatsApp template API. Configure these secrets on the main GFT server only:

- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_WHATSAPP_FROM`: the approved WhatsApp business sender in international format
- `TWILIO_ADMIN_INVITE_CONTENT_SID`: an approved WhatsApp template whose variables are `1` = invitee name, `2` = role, `3` = full private invitation URL

Suggested template: “Hello {{1}}, you are invited as {{2}} at Guvaza Family Trust. Accept your private invitation within 48 hours and create your own password: {{3}}. Do not forward this invitation.” The provider must approve the template and enable the sender; entering a recipient's number does not establish this connection. Follow the provider's recipient opt-in requirements.

Reference: https://www.twilio.com/docs/content/send-templates-created-with-the-content-template-builder

## Results and fallback

Each channel reports ACCEPTED, NOT_CONFIGURED, FAILED or NOT_REQUESTED. These results and provider references are saved with the invitation. A timeout may mean the send was accepted without a response; check the provider before resending. No automatic retry sends duplicate messages.

If automatic sending is unavailable, use the addressed email draft or WhatsApp message buttons and press Send in that application. These contain the same private link. Creating another invitation invalidates the previous link, so share the most recent one. Contact details are stored on the server and are not embedded in the URL.

Verification uses isolated provider fixtures and a temporary PostgreSQL-compatible test database, never real recipients. No live message delivery is claimed by these tests.

## Company offices

The Companies Admin, Accountant and Finance Admin use the same delivery connection in Company Offices → People & invitations. The form includes a WhatsApp number, saved against the company officer. New invitations, reissued invitations and password-reset invitations send to the saved officer email and number, and persist each channel's result. Existing staff without a saved number receive email attempts; WhatsApp is reported as no number saved. Their supervising office can suspend and replace an outdated assignment when necessary. Changing the browser's selected company or office never changes the saved recipient of a reissue or reset. Company-office permissions and one-time activation remain enforced by the server.
