# Add events through the agent endpoint

Adding an event is data, not code. Push it to this endpoint from any source: an email, a website, a flyer, or an Instagram post. Change code only when the endpoint cannot express the event.

```
POST https://www.westfieldbuzz.com/api/ingest/agent-events
Authorization: Bearer <AGENT_INGEST_KEY>
Content-Type: application/json

{ "events": [ ... ] }
```

A request takes up to 100 events. Instagram and other events can share a request.

## Event from an email or a website

```json
{
  "events": [
    {
      "source_name": "Mayor Berman's Westfield Weekly",
      "title": "Holiday Carolers and Jazz Trio",
      "date": "2026-12-19T12:00",
      "endDate": "2026-12-19T15:00",
      "location": "Elm & East Broad Streets",
      "town": "Westfield",
      "category": "Music"
    }
  ]
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `source_name`, `source_url`, or `source_id` | At least one | `source_url` is any `https` link. The event page links to it. |
| `external_id` | No | Your own permanent ID for the event. |
| `title` | Yes | Up to 200 characters. |
| `date` | Yes | `YYYY-MM-DDTHH:MM`, read as Eastern time. A time with an offset or `Z` also works. At most 14 days past or 366 days ahead. |
| `endDate` | No | Same format. At most 72 hours after `date`. |
| `location` | Yes | The venue or corner. |
| `town` | Yes | Places known to be more than 10 miles from Westfield are dropped. |
| `category` | No | One of `EVENT_CATEGORIES` in `app/src/lib/events/types.ts`. The default is `Community`. |
| `status` | No | `scheduled` (default), `cancelled`, or `postponed`. |
| `description` | No | Cut at 4,000 characters. |

`image_url` works only for Instagram posts. On other events it is reported and ignored.

### How a repeat push finds the same event

- **With `external_id`:** source + `external_id`. The title, date, and time can all change.
- **Without it:** source + title + Eastern date. The time, place, and description can change. A new title or date makes a second event.

The source is `source_id` if sent, then `source_name`, then the host of `source_url`. Send the same one each time. Two showings on one day need their own `external_id`.

## Event from an Instagram post

Send `instagram_handle` and `post_url` instead of the `source_` fields. `post_url` must be a post or reel. `image_url` can be a direct Instagram image link. If either Instagram field is present, the Instagram rules apply.

Each push with Instagram events must hold the whole current Instagram list. An Instagram event that is missing from three pushes in a row is taken down.

## How long events stay up

- **Email and website events** stay up until they are over. Push each one once. Push it again only to change it.
- **Instagram events** are hidden 36 hours after the last push that included them. Push the whole list every day.
- **Events from venue and town calendars** are hidden after 36 hours without a successful check. The site checks them every morning.

To cancel an email or website event, push it again with the same source and title (or `external_id`) and `"status": "cancelled"`. Leaving it out of a push does nothing. An admin can remove an event at `/admin/events`.

## Read the response

- `dropped`: events that were not accepted, each with a `reason`. Fix them and push again.
- `held`: events that match one already listed, or conflict with one. They are saved in the `eventCandidates` collection, which no admin page shows yet. **Do not push a held event again.** If the listing it matches came from another source, that listing stays up. If it came from an earlier push of the same kind, a second push takes it off the site until an operator fixes it.
- `created`, `updated`, `verified`: what was saved. `verified` means nothing changed.

An event matches one from another source when both have the same page link and day, or the same title, day, and town or venue. This includes events added by hand at `/admin/events`. An event worded differently, with a different link, is not matched and will be listed twice.
