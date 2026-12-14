# Backlog

## Waits for the owner

- PHONE-1: can the host enter and cancel bookings for guests who call?
- The host's notices at the bottom of the window on a phone: right or not?

## In progress

Nothing. The night's work is in `main`, merged by the owner by hand; `main` is at 063ca47. The night of 2026-12-14: see `docs/factory/nights/2026-12-14.md`

## Next

- Clean-up: never remove a work folder that has a `data/` folder without asking the owner. On 2026-12-14 this wasn't checked for `booking-address`, and the owner may have booked there
- Small things from the night: "Seat at ..." and "Move" have no Undo; a later party at the door gets a "Seat" button although somebody has waited longer; "a few bookings" for one phone number is vague; "Anywhere: we picked one that fits" reads oddly; if the browser stores nothing, a reload after a lost answer can still book twice
- The host can look at other days, but not change anything there; moving another day's booking is refused only by the screen
- The restaurant's phone number, for "please call us"; made up until the owner gives one
- The assumptions listed in the plan, if the owner wants them different
- Try it on a real iPhone, in Safari, through the owner's own address

## On hold

- Before real guests use it:
  - https only: the tunnel must send http on to https
  - deleting old guest data, and the copies the app makes of an older data file; a backup of the data file
  - by trying, a stranger can find out whether a phone number has bookings, and can use up its limit
  - invented phone numbers get round the limit of 3, and so does a direct call to the server
  - strangers can keep the host out on a new browser, though not on one where the host has signed in before
- The restaurant's real tables, in place of the made-up room (BK-4)
- Opening the app to real guests: today it runs on the owner's Mac only
