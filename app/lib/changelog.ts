// Blythar Bazaar patch notes and Blythar Bulletin posts.
// Newest first. The home page Bulletin shows the first few posts; /changelog shows every release.

export type NoteGroup = { title?: string; items: string[] };
export type NoteSection = { title: string; groups: NoteGroup[] };
export type Release = {
  version: string;
  slug: string;
  title: string;
  date: string; // YYYY-MM-DD
  summary: string;
  sections: NoteSection[];
};

export type BulletinPost = {
  date: string; // YYYY-MM-DD
  tag: 'Patch Notes' | 'News';
  title: string;
  body: string;
  href: string;
  cta: string;
};

export const RELEASES: Release[] = [
  {
    version: '2.0',
    slug: 'update-2-0',
    title: 'Update 2.0',
    date: '2026-12-17',
    summary:
      'Blythar Bazaar grows from a market tracker into a full Dark and Darker companion. Update 2.0 brings the Dungeon Map, the Compendium, Crafting, the Custom Play Room Board, a rebuilt Kit Builder, accounts with friends and profiles, and a new look across the whole site.',
    sections: [
      {
        title: 'New Content',
        groups: [
          {
            title: 'Dungeon Map (Beta)',
            items: [
              'Added the Dungeon Map. Choose Expeditions or Skirmishes, then a map, a mode and a floor.',
              'Every room on a floor is laid out together like a puzzle, arranged as close to a square as the rooms allow.',
              'Each spawn has its own symbol: chests, ornate chests and hoards, bosses, monsters, portals and exits, shrines and altars, ores, herbs, traps, keys and loose loot.',
              'Zoom with the buttons, Ctrl + scroll, a trackpad or a pinch, and drag the board to move around. Fit resets the view.',
              'Room names sit in the middle of each room, with a switch to hide them.',
              'Each room can be shown or hidden, and the board closes back into a square around the rooms left.',
              'Show or hide whole categories, or single items inside a category.',
              'Search a map for an item, chest, monster or shrine.',
              'Pins are bigger and shrink as you zoom in, so the board stays readable. Hover a pin to see what it is.',
              'Clicking a pin opens a full details window: what can spawn there and the odds (including Elite and Nightmare variants), vitals, attacks and abilities, the 3D model, and drop chances that link to Item Check. Clicking a room away from a pin opens the room view.',
              'Mark spots as checked while you run a map.',
              'Signed-in players can drop their own pins, sort them into categories with a name and colour, and invite friends to a category as View only or Can edit. The owner can change access or remove anyone.',
            ],
          },
          {
            title: 'Compendium',
            items: [
              'Added the Compendium, a bestiary of monsters and bosses with 3D models, stats and loot tables.',
              'Added a Containers tab with models, loot tables and spawn links.',
              'Added a loot source browser with a drop calculator.',
              'Filter by map, and follow spawn links straight to the pin on the Dungeon Map.',
            ],
          },
          {
            title: 'Crafting',
            items: [
              'Added the Crafting calculator, priced from live market values, with a rarity selector.',
              'Added the Profit Scanner, now the default tab, with merchant and profitability filters and rarity-coloured names.',
              'Added a craft card gallery.',
              'Watched crafts show in a ticker on the home page.',
            ],
          },
          {
            title: 'Room Board (Custom Play)',
            items: [
              'Added the Room Board for Custom Play. Verified hosts post a room code; anyone can join with a character name.',
              'Rooms are Expedition (Normal or High Roller) or Skirmish (Squire Royale or Arena), with map, region and party size from 2 to 21.',
              'Hosts can set rarity, gear score range, Arena round settings, language, a note and a verified-only switch.',
              'Hosts tick players in within 60 seconds, can remove players at any time, and starting the game closes the room to new joins.',
              'Every room has its own chat and a share link.',
              'Your hosted room is pinned to the top of the board. Filter rooms by type, map, region, open spots, verified hosts and host rating.',
            ],
          },
          {
            title: 'Kits',
            items: [
              'Rebuilt the Kit Builder: perks, skills, spells, gear, computed stats, kit cost and share links.',
              'Added a three-tier kit cost breakdown.',
              'Added the Kits hub and Community Kits. Publish your kits and search everyone else\'s by tag, game mode and creator.',
              'Edit or delete your own published kits. Drafts in the Kit Builder save themselves.',
              'Kit cards show vital stats, a character preview and a Show all option.',
            ],
          },
          {
            title: 'Accounts and Social',
            items: [
              'Sign in with Google, Discord or an email link.',
              'Profiles with an about-me, avatar, comments, kits and room history.',
              'Rate other players after a room, from 1 to 5 stars.',
              'Verify your characters with a screenshot of your nameplate. Characters re-verify each season, and a characters page keeps your levels up to date.',
              'Friends with a live-updating list, direct messages, and sharing of kits and rooms.',
              'Block players, report profiles with image, video or link evidence, and choose your notification preferences.',
            ],
          },
        ],
      },
      {
        title: 'Market and Tools',
        groups: [
          {
            items: [
              'Your watchlist now syncs to your account.',
              'Set a target price on a watched item. When a matching listing drops to it, you get a notification and, if you choose, an email.',
              'Save market searches to your account.',
              'Verified traders show in green with a check mark in Live Trade Chat, and their names link to their profiles.',
              'The home page shows how many players are online, in dungeons and in the lobby.',
              'Crafting prices load faster.',
            ],
          },
        ],
      },
      {
        title: 'Quality of Life',
        groups: [
          {
            items: [
              'New header with an account menu (View Profile, Edit Page, Verified Characters, Sign out) plus Friends and Notifications buttons.',
              'The header squeezes to fit small screens instead of hiding behind a menu button.',
              'The same menu now appears on the Room Board pages, including Map, Compendium and Crafting.',
              'The Solmoe KimDaeGeon font is used across the whole site.',
              'The Room Board shares the market\'s look, font, background and Blythar logo, with subtle motion.',
              'Pages that fail to load now show a themed panel with a Retry button.',
            ],
          },
        ],
      },
      {
        title: 'Performance',
        groups: [
          {
            items: [
              'Market, chat and game data are cached, so pages load faster and the site stays within DarkerDB\'s request limits.',
              'If DarkerDB is slow to answer, pages show the last good data instead of an error.',
            ],
          },
        ],
      },
      {
        title: 'Bug Fixes',
        groups: [
          {
            items: [
              'Fixed friends showing twice in the friends list.',
              'Fixed some page scripts that stopped working because of an apostrophe.',
              'Fixed the pinned hosted room failing to load.',
              'Fixed room chat, the Start game button, review popups repeating and the host timer.',
              'Host links that went stale now fix themselves, and recent host links stay valid.',
              'Fixed several Kit Builder stat calculations.',
              'Dungeon Map: fixed the search list hiding behind the panel below it.',
              'Dungeon Map: The Forgotten Castle no longer shows twice in the map list.',
              'Dungeon Map: loose loot spots are named properly instead of all showing as "Ground".',
              'Dungeon Map: Tower Bridge now draws one room wide and two tall.',
            ],
          },
        ],
      },
    ],
  },
];

export const BULLETIN: BulletinPost[] = [
  {
    date: '2026-12-17',
    tag: 'Patch Notes',
    title: 'Update 2.0 is here',
    body: 'Dungeon Map, Compendium, Crafting, the Room Board, a rebuilt Kit Builder, accounts and a new look. Read everything that changed.',
    href: '/changelog',
    cta: 'Read the patch notes',
  },
  {
    date: '2026-12-17',
    tag: 'News',
    title: 'Dungeon Map enters beta',
    body: 'See every room on a floor at once, filter spawns, check monster and chest odds, and share pins with friends.',
    href: '/map',
    cta: 'Open the map',
  },
  {
    date: '2026-12-17',
    tag: 'News',
    title: 'Crafting and the Compendium',
    body: 'Find profitable crafts at today\'s market prices, and look up every monster, boss and container with its loot.',
    href: '/crafting',
    cta: 'Start crafting',
  },
];

export function formatNoteDate(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
