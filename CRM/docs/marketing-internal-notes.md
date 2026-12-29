# Marketing scope: internal notes (not for the client yet)

These are the internal notes behind the client-facing document "Marketing in Launchpad: our understanding of the scope"
(Claude Doc: https://claude.ai/artifact/23wEm31qagAR29oscocsVK), written after the call with Sal and May on 2026-12-22.
The user removed these two sections from that document on 2026-12-28 because they are not to be sent to the client yet.

## What we need from the client

- **Access to the Facebook and Instagram pages** for Quality First Turf and Quality First Patios, so Launchpad can read and answer chats and, later, post content.
- **The new Meta Business account for WhatsApp**, which is already being set up for the texting milestone.
- **A few examples of posts and emails they like**, and any words, offers or colours they always use, so AI writes in their voice.
- **Their logo files**, for posts and emails.

## Open questions for the client's scope document

Where the client has no preference, we go with what the document describes.

1. Should the Messenger and Instagram chats from their current pages come into Launchpad, or only conversations on the new Meta account?
2. Besides Facebook and Instagram, which platforms do they want content for, if any?
3. Should approved posts go out automatically on a schedule, or do they prefer to download them and post themselves?
4. For follow-ups on past chats, how far back should AI look, and are there clients it should never contact?
5. Roughly how many contacts would receive email blasts, and how often would they send them?

## Meta rules checked (2026-12-28, via web search of Meta's developer docs)

- WhatsApp: a 24-hour customer service window opens on each user message; free-form messages only inside it; outside it only approved templates, and only to users who opted in. ([Meta: service messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages))
- Messenger and Instagram: 24-hour standard messaging window; the HUMAN_AGENT tag lets a person reply up to 7 days after the user's message, for support only, and needs approved permission (not available in development mode). ([Meta: Human Agent](https://developers.facebook.com/docs/features-reference/human-agent), [Meta: messaging policy](https://developers.facebook.com/documentation/business-messaging/messenger-platform/policy))
- Conversations API: message details only for the 20 most recent messages of each conversation; inactive Requests-folder conversations (30 days) are not returned. This limits the "AI follow-up on past conversations" feature. ([Meta: Conversations API](https://developers.facebook.com/documentation/business-messaging/messenger-platform/conversations))
- Confirmed in the browser on 2026-12-28 on Meta's own pages:
  - **Message tags retired.** Meta's Messenger changelog (entry of 2026-03-27): from 2026-04-27, API requests with `CONFIRMED_EVENT_UPDATE`, `ACCOUNT_UPDATE` or `POST_PURCHASE_UPDATE` get error 100; Meta says to move to Utility Templates or the Marketing Messages API. `HUMAN_AGENT` is not in that list. ([Meta: Messenger changelog](https://developers.facebook.com/documentation/business-messaging/messenger-platform/changelog))
  - **WhatsApp service messages now charged.** Meta's pricing page: from 2026-10-01, replies inside the 24-hour window ("service" messages) are charged per delivered message after a free tier of 1,000 a month per business phone number (no roll-over). Without a payment method in Billing Hub, Meta stops delivering them once the free 1,000 are used. Users' messages to the business stay free. ([Meta: WhatsApp pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing))
- Also on Meta's changelog (entry of 2026-09-28): for conversations started from a Click-to-Messenger or Click-to-Direct ad, the standard messaging window can last up to 7 days from the person's first message. Other conversations keep the 24-hour window.
- For promotional follow-ups on Messenger outside the window, Meta's route is the paid Marketing Messages API (opted-in subscribers, frequency caps). This matters for "AI follow-up on past conversations".
