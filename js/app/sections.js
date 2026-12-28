/* The marketplace "experiences". Filters map straight onto the listing API, so adding one never needs new code. */
export const SECTIONS = {
  services: { title: 'Skills & Talents', icon: 'person-workspace', tone: 'teal', blurb: 'Designers, tailors, photographers, musicians, writers, programmers, artisans, consultants — find someone who can make it happen.', filter: { category: 'services-skills' }, cta: ['Offer a service', 'booking'], empty: 'No skills or services listed yet.' },
  rentals: { title: 'Rentals & Leasing', icon: 'key', tone: 'gold', blurb: 'Cameras, tools, venues, vehicles, equipment and spaces — rent it for a day, lease it for a year.', filter: { type: 'rent,lease' }, cta: ['Rent something out', 'rent'], empty: 'Nothing is listed for rent or lease yet.' },
  ideas: { title: 'Ideas & Opportunities', icon: 'lightbulb', tone: 'violet', blurb: 'Sell or license an idea, find investors, collaborators and business partners.', filter: { category: 'ideas-opportunities' }, cta: ['Publish an idea', 'idea'], empty: 'No ideas or opportunities published yet.' },
  brands: { title: 'Brands & Businesses', icon: 'shop-window', tone: 'gold', blurb: 'Businesses for sale, partnerships, franchises, websites and brand assets.', filter: { category: 'brands-businesses' }, cta: ['List a business', 'opportunity'], empty: 'No brands or businesses listed yet.' },
  events: { title: 'Events & Tickets', icon: 'ticket-perforated', tone: 'sky', blurb: 'Concerts, workshops, exhibitions, festivals, masterclasses, webinars and experiences.', filter: { category: 'events-tickets' }, cta: ['List an event', 'event'], empty: 'No events listed yet.' },
  wanted: { title: 'Wanted Board', icon: 'search-heart', tone: 'leaf', blurb: "Can't find it? Post what you need and let sellers come to you.", filter: { type: 'wanted' }, cta: ['Request something', 'wanted'], empty: 'No requests posted yet.' },
  'make-it-happen': { title: 'Make It Happen', icon: 'rocket-takeoff', tone: 'plum', blurb: 'Publish a project and find partners, investors, sponsors, volunteers and skilled contributors, or offer your skills to someone else’s.', filter: { category: 'ideas-opportunities', type: 'wanted' }, cta: ['Start a project', 'opportunity'], empty: 'No projects are looking for people yet. Be the first.' },
  swap: { title: 'Swap It', icon: 'arrow-left-right', tone: 'violet', blurb: 'Exchange products, services and skills — say what you offer and what you want in return.', filter: { type: 'exchange' }, cta: ['Start a swap', 'swap'], empty: 'No swaps listed yet.' },
};
export const COMING = {
  promote: { title: 'Promote Anything', icon: 'megaphone', tone: 'coral', phase: 4, blurb: 'Advertise products, brands, services, events, music, courses and campaigns with 7, 14 or 30-day packages and clearly labelled sponsored placements.' },
  play: { title: 'Play Zone', icon: 'controller', tone: 'plum', phase: 5, blurb: 'Daily trivia, quizzes, price guessing and challenges with a points ledger, leaderboards and vouchers.' },
};
export const CITIES = ['Lagos', 'Abuja', 'Port Harcourt', 'Ibadan', 'Kano', 'Enugu', 'Benin City', 'Kaduna'];
