// What the restaurant has decided, in one place. Change it here and restart; nothing else repeats these numbers.
export const settings = {
  restaurant: 'The Restaurant',
  phone: '020 7946 0100',                                 // MADE UP, nobody answers there. Put in the real one before real guests use the app

  opening: {
    first: '17:30', last: '21:30', everyMinutes: 30,     // when a booking can start
    closedOn: [1],                                        // 0 is Sunday, 1 is Monday
    daysAhead: 6,                                         // today and the next six days
    eveningEnds: '05:00',                                 // until then, the night still belongs to the evening before
  },

  countryCode: '44',                                      // phone numbers without a country code are from here

  groups: { atOnceUpTo: 7, most: 8 },                     // up to 7 are booked at once, 8 wait for a yes, more call us (BK-1)

  onePhone: { coming: 3, unanswered: 1 },                 // how many coming bookings one phone number can have, and how many of them can be groups of 8 waiting for a yes (GUARD-2)

  stay: [                                                 // how long the table is theirs (TIME-1)
    { upTo: 2, minutes: 90 },
    { upTo: 4, minutes: 120 },
    { upTo: Infinity, minutes: 150 },
  ],

  late: {                                                 // LATE-1
    amberAfter: 10, heldFor: 15, keepMore: 10,            // minutes
    guestCanSay: [10, 20, 30],
  },

  host: {
    seatEarly: 15,                                        // "Arrived" is possible this many minutes before the booked time
    nextIsNear: 15,                                       // the host is warned this many minutes before the next party needs a table
  },

  lengths: { name: 80, phone: 30, note: 300 },            // characters

  signIn: {
    hoursSignedIn: 14,                                    // one evening
    wrongAttempts: 5, perMinutes: 5,                      // after five wrong passwords in five minutes: wait
    daysMarked: 90,                                       // a browser where the host has signed in is known for so long, and has its own five (GUARD-1)
    shortestPassword: 12,
  },
};

export const stayFor = (people: number): number => settings.stay.find(one => people <= one.upTo)!.minutes;

// The made-up room (BK-4). `npm run db:new` writes it into the data file; the app reads it from there.
export const madeUpRoom = {
  tables: [
    { id: 1, seats: 2, byWindow: true }, { id: 2, seats: 2, byWindow: true }, { id: 3, seats: 2, byWindow: true }, { id: 4, seats: 4, byWindow: true },
    { id: 5, seats: 4, byWindow: false }, { id: 6, seats: 4, byWindow: false }, { id: 7, seats: 4, byWindow: false }, { id: 8, seats: 4, byWindow: false },
    { id: 9, seats: 6, byWindow: false }, { id: 10, seats: 6, byWindow: false },
  ],
  joins: [[1, 2], [5, 6], [7, 8]] as [number, number][],
};
