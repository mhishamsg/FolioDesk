import type { BlogCategoryId } from '../types.ts';

export function createSampleFilesForCategory(category: BlogCategoryId): File[] {
  if (category === 'food') {
    const pressRelease = `FOR IMMEDIATE RELEASE
Saffron & Cedar Opens Second Halal-Certified Mediterranean Kitchen in Kuala Lumpur

KUALA LUMPUR, 14 October 2026 - Saffron & Cedar Hospitality Group today announced the opening of its second flagship restaurant in Bangsar South, expanding its menu of wood-fired Levantine dishes and plant-forward seasonal plates.

The 78-seat dining room serves 100% JAKIM halal-certified meats alongside dedicated vegan mezze platters, cold-pressed pomegranate glazes, and house-baked flatbreads. All cooking oils and kitchen prep stations are separated to maintain allergen and dietary integrity.

"Guests asked for an evening dining space where families and colleagues can share traditional grilled platters alongside creative plant-based dishes without compromise," said Nadia Al-Mansoor, Co-Founder and Head Chef at Saffron & Cedar. "Every ingredient on our Bangsar South menu is traceable to local Malaysian farms and certified suppliers."

Key Opening Details:
- Location: Ground Floor, The Sphere, Bangsar South, Kuala Lumpur
- Opening Date: 1 November 2026
- Seating Capacity: 78 indoor seats and 16 terrace seats
- Operating Hours: Tuesday to Sunday, 11:30 AM to 10:30 PM
- Signature Menu Additions: Smoked Eggplant Muhammara (vegan), 12-Hour Lamb Mandi, Cardamom Date Tart

Media Contact: press@saffroncedar.example
`;
    const csvMetrics = `Metric,Bangsar South Flagship,Original Bukit Damansara
Opening Date,2026-11-01,2024-05-12
Total Seats,94,52
Halal Certification,JAKIM Certified,JAKIM Certified
Vegan Menu Share,38%,28%
Local Farm Suppliers,14,9
`;
    return [
      new File([pressRelease], 'saffron-cedar-press-release.txt', { type: 'text/plain' }),
      new File([csvMetrics], 'restaurant-expansion-metrics.csv', { type: 'text/csv' }),
    ];
  }

  if (category === 'islamic') {
    const pressRelease = `COMMUNITY ANNOUNCEMENT
Mercy Hands Foundation Launches 2026 Winter & Ramadan Community Pantry Network

SINGAPORE, 2 November 2026 - Mercy Hands Foundation has launched a neighborhood pantry and hot-meal initiative across six community centers to support low-income families, elderly residents, and single-parent households ahead of the winter season and early Ramadan preparations.

Working with 180 local volunteers and four neighborhood mosques, the network distributes weekly fresh produce boxes, halal pantry staples, and pre-packed Iftar meal vouchers for families facing rising living costs.

"Faith calls us to care for our neighbors quietly, consistently, and with dignity," said Ustaz Karim Hassan, Director of Community Outreach at Mercy Hands Foundation. "Our pantry model lets families choose groceries directly off the shelf so every household receives what suits their kitchen and dietary needs."

Program Figures (Confirmed Q4 2026):
- Participating Community Centers: 6
- Partner Mosques: 4
- Registered Volunteers: 180
- Weekly Household Allocation: 450 families
- Program Start Date: 10 November 2026
`;
    return [
      new File([pressRelease], 'mercy-hands-community-initiative.txt', { type: 'text/plain' }),
    ];
  }

  if (category === 'lifestyle') {
    const pressRelease = `TRAVEL & HOSPITALITY RELEASE
Kyoto Riverside Heritage Inn Introduces Family Suites and Muslim-Friendly Dining

KYOTO, 18 November 2026 - Kamo River Ryokan has completed a six-month refurbishment introducing eight multi-generational family suites and a certified Muslim-friendly kaiseki breakfast service overlooking the Takase canal.

Each suite accommodates up to five guests with tatami sleeping alcoves, private cedar soaking tubs, dedicated prayer mats with Qibla direction markers, and refillable glass water stations to eliminate single-use plastics. The kitchen sources seasonal Kyoto vegetables, sustainable line-caught seafood, and halal-certified poultry prepared in dedicated cookware.

"Modern travelers want cultural immersion without having to worry about basic family comfort or dietary clarity," said Kenji Takahashi, General Manager of Kamo River Ryokan. "By training our culinary and guest-relations teams, we hope every family feels genuinely welcomed."

Property Highlights:
- Suites Added: 8 multi-generational family suites
- Eco Commitment: Zero single-use plastic toiletries; 100% solar-heated bath water
- Dining: Plant-based shojin ryori and Muslim-friendly breakfast options
- Reopening Date: 1 December 2026
`;
    return [
      new File([pressRelease], 'kamo-river-ryokan-travel-release.txt', { type: 'text/plain' }),
    ];
  }

  const techRelease = `PRODUCT & ENGINEERING BRIEF
CloudPulse Announces EdgeCache 3.0 for Sub-20ms Static and API Delivery

LONDON, 24 November 2026 - CloudPulse Technologies today released EdgeCache 3.0, a distributed caching layer engineered for European and Asia-Pacific web applications that require low-latency content delivery without complex origin reconfiguration.

EdgeCache 3.0 introduces automated cache-key normalisation, instant stale-while-revalidate purging across 42 regional points of presence, and native Brotli-11 pre-compression for JavaScript and JSON payloads. In benchmark testing across 120 production storefronts, median Time to First Byte (TTFB) dropped from 118ms to 17ms while origin egress bandwidth fell by 64%.

"Engineering teams should not have to maintain fragile custom Varnish rules just to keep global storefronts fast," said Dr. Priya Nair, VP of Infrastructure at CloudPulse Technologies. "EdgeCache 3.0 ships with safe defaults that cut origin load in minutes."

Technical Specifications:
- Regional Points of Presence: 42
- Median TTFB Improvement: 118ms reduced to 17ms
- Origin Bandwidth Reduction: 64%
- Supported Protocols: HTTP/3, QUIC, TLS 1.3
- General Availability: 1 December 2026
`;
  return [
    new File([techRelease], 'cloudpulse-edgecache-brief.txt', { type: 'text/plain' }),
  ];
}
