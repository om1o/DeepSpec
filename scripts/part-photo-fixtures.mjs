// Visual development selections only. Expected names never enter a provider request.
const engine = ["exterior/Camry_3SFE.JPG", "8908893d5a21ac420da137057f98c248fe81bbf803486a432930ed2b16e8d288"];
const exterior = ["exterior/Ford_Mustang_.jpg", "38992b6c3abb2a93d5ab83a2b1842af27dcc2a3a1585d3bb05ba7ea97059d68b"];
const suspension = ["Suspension.jpg", "90d9977ecbda7105032e160b351a63de63bcfc0f8d6042e29ca868952b4a341b"];

export const photoCases = [
  { photo: engine, box: [0.215, 0.225, 0.17, 0.205], expected: "Alternator" },
  { photo: engine, box: [0.273, 0.555, 0.065, 0.078], expected: "Oil dipstick",
    aliases: ["Dipstick", "Dipstick handle", "Oil dipstick handle", "Engine oil dipstick", "Engine oil dipstick handle"] },
  { photo: exterior, box: [0.03, 0.49, 0.16, 0.145], expected: "Grille",
    aliases: ["Front grille", "Radiator grille", "Front radiator grille"] },
  { photo: exterior, box: [0.292, 0.565, 0.147, 0.35], expected: "Wheel and tire assembly",
    aliases: ["Wheel", "Front wheel", "Front wheel assembly", "Wheel assembly", "Front wheel and tire assembly", "Wheel and tire"] },
  { photo: suspension, box: [0.76, 0.16, 0.24, 0.65], expected: "Tire",
    aliases: ["Tyre", "Front tire", "Front tyre", "Tire tread", "Tyre tread"] },
  { photo: suspension, box: [0, 0.25, 0.47, 0.30], expected: "Suspension control arm",
    aliases: ["Control arm", "Front control arm", "Upper control arm", "Front upper control arm", "Upper wishbone"] },
];

const bay = ["inspection/06LSV8.jpg", "b2b5109e9c73516e41e1a34d57debc1ada932ca9295248058658e2ad165a8521"];
const dash = ["inspection/90_dash_pod_(Small).JPG", "4bd8687d45c78f8a81bfbbaf1d43b419de009a1b2c99986bf149eacd08a2341c"];
const brake = ["inspection/Hamulec_tarczowy.jpg", "2fa66ed1602ec4789657acac70af6094fd99e58b71a4e7f88c0406fc2527e239"];

export const inspectionCases = [
  { photo: bay, box: [0.212, 0.089, 0.495, 0.534], expected: "Engine cover",
    aliases: ["Engine trim cover", "Decorative engine cover", "Plastic engine cover"] },
  { photo: bay, box: [0.597, 0.456, 0.274, 0.263], expected: "Air intake hose",
    aliases: ["Intake hose", "Intake boot", "Intake duct", "Air intake duct", "Air intake tube", "Engine air intake hose"] },
  { photo: dash, box: [0.222, 0.294, 0.324, 0.257], expected: "Instrument cluster",
    aliases: ["Gauge cluster", "Instrument panel cluster", "Dashboard instrument cluster"] },
  { photo: dash, box: [0.316, 0.177, 0.409, 0.707], expected: "Steering wheel",
    aliases: ["Steering wheel assembly"] },
  { photo: brake, box: [0.018, 0.220, 0.275, 0.650], expected: "Brake caliper",
    aliases: ["Caliper", "Brake calliper", "Disc brake caliper", "Brake caliper assembly"] },
  { photo: brake, box: [0.235, 0.189, 0.719, 0.732], expected: "Brake rotor",
    aliases: ["Brake disc", "Brake disk", "Disc brake rotor"] },
];

const subaru = ["contrast/subaru.jpg", "352d57f509c918fafae46dd62f2055f8baf4e112ed0e5a84eafc2e42d5f4ca52"];
const siena = ["contrast/siena.jpg", "863e85603204ebb57b9ee37a1de975b7721f8f760e105694798268c9e8a0d129"];
const defender = ["contrast/defender.jpg", "c8591d68a2790bcc1193e11c8a0c33e26c4ed08add2c67209c8e94577a85ea5b"];

export const contrastCases = [
  { photo: subaru, box: [0.69, 0.33, 0.177, 0.18], expected: "Automotive battery",
    aliases: ["Battery", "Car battery", "12V battery", "12-volt battery", "12V car battery", "12V automotive battery", "Starter battery"] },
  { photo: subaru, box: [0.51, 0.687, 0.23, 0.17], expected: "Air filter housing",
    aliases: ["Air filter box", "Engine air filter housing", "Air cleaner housing", "Air cleaner box", "Airbox", "Air box"] },
  { photo: siena, box: [0.494, 0.134, 0.426, 0.213], expected: "Headlight",
    aliases: ["Headlamp", "Headlamp assembly", "Headlight assembly", "Front headlight", "Front headlight assembly"] },
  { photo: siena, box: [0.43, 0.67, 0.214, 0.148], expected: "Fog light",
    aliases: ["Fog lamp", "Fog lamp assembly", "Fog light assembly", "Front fog lamp", "Front fog light", "Front fog light assembly"] },
  { photo: defender, box: [0.102, 0.65, 0.445, 0.088], expected: "Exterior door handle",
    aliases: ["Door handle", "Outside door handle", "External door handle", "Exterior door handle assembly", "Outside door handle assembly"] },
  { photo: defender, box: [0.713, 0.252, 0.227, 0.15], expected: "Door hinge",
    aliases: ["Rear door hinge", "External door hinge", "Exterior door hinge", "Door hinge assembly"] },
];

const pickup = ["contrast/pickup-engine.jpg", "420290029f9f6575be72a12c8928b3e7013702c264e5bf0c06a4247f295510b4"];
const turbo = ["contrast/ecoboost-engine.jpg", "6e468001473140f47ff0582af434ca0eaf77379c5280549c970757fc290539c3"];

export const engineCases = [
  { photo: pickup, box: [0.6522, 0.7044, 0.0655, 0.0991], expected: "Radiator cap",
    aliases: ["Radiator pressure cap", "Coolant radiator cap", "Radiator filler cap"] },
  { photo: pickup, box: [0.7107, 0.1009, 0.0534, 0.1363], expected: "Brake fluid reservoir",
    aliases: ["Brake master cylinder reservoir", "Brake master cylinder fluid reservoir", "Master cylinder reservoir"] },
  { photo: pickup, box: [0.3992, 0.5487, 0.2016, 0.2655], expected: "Radiator fan shroud",
    aliases: ["Fan shroud", "Cooling fan shroud", "Engine cooling fan shroud", "Radiator cooling fan shroud"] },
  { photo: turbo, box: [0.3439, 0.5607, 0.1609, 0.1848], expected: "Wastegate actuator",
    aliases: ["Turbocharger wastegate actuator", "Turbo wastegate actuator", "Pneumatic wastegate actuator"] },
  { photo: turbo, box: [0.1541, 0.2016, 0.4264, 0.2959], expected: "Exhaust manifold",
    aliases: ["Engine exhaust manifold", "Exhaust header", "Turbo exhaust manifold"] },
  { photo: turbo, box: [0.7648, 0.0594, 0.1486, 0.1382], expected: "Timing chain",
    aliases: ["Camshaft timing chain", "Cam chain", "Camshaft drive chain", "Engine timing chain"] },
];

const plug = ["contrast/plug.jpg", "013bbbf82f2b2a9c0a2a8be23445516cf81f226946a5ebddd60d971faec163bd"];
const link = ["contrast/link.jpg", "2541b83c28da5157c634e0a58f7c3693bc77ae682eeff14bf59a9d25112d6149"];
const oilFilter = ["contrast/oil-filter.jpg", "9af4cf6c3e9b9bcc701b3a2c00f9ee657d00021aecfc0233ae6c00b9a2b6bb2d"];

export const markingCases = [
  { id: "stamp", photo: plug, box: [0.17, 0.625, 0.66, 0.067], literal: "CR9EK" },
  { id: "ribs", photo: plug, box: [0.244, 0.207, 0.438, 0.134], literal: null },
  { id: "rating", photo: link, box: [0.336, 0.15, 0.36, 0.177], literal: "30A" },
  { id: "pleats", photo: oilFilter, box: [0.29, 0.431, 0.158, 0.315], literal: null },
  { id: "window", photo: defender, box: [0.408, 0.134, 0.096, 0.043], literal: "43R-000981" },
  { id: "handle", photo: defender, box: [0.102, 0.65, 0.445, 0.088], literal: null },
];

const leverShock = ["workshop/lever-shock.jpg", "a5b7a5192bf172e86c53fcf9b742e844b0b97c8f58511354c565a049b134e29e"];
const heaterCore = ["workshop/heater-core.jpg", "79dc16d4e727e45d7fc8e5bb21b662b7d34af1bc02215b9b93434cb423b7f43e"];
const trailerSocket = ["workshop/trailer-socket.jpg", "0b655748adc7afc93635b5b12e772a2a862573a67453ca79ed7c10c2f91b4a89"];
const clutchDisc = ["workshop/clutch-disc.jpg", "928f68e2125609480d275e582b39da4660a62451ea3bc2c6954fb3b29254c1d2"];
const fordEngine = ["workshop/ford-engine.jpg", "060f845ba63b83af286279ac5dc982dd790731f046d0d4ba891c3867a2c8a713"];
const timingBelt = ["workshop/timing-belt.jpg", "d6a1f5b88a8cc5a7c954a16490e62cccc3b09ca972282c09d3a3255b6624b5a0"];
const climateControl = ["workshop/climate-control.jpg", "98e0d27323387d9ac16b2fe2bad153e146567db0ffe52c3519f1c5f513f0b800"];
const consolePhoto = ["workshop/console.jpg", "d33c9e5173f8a647ac7196b159e549799c24308c79666fe2b0e9ae62f4621fc4"];
const lightning = ["workshop/lightning.jpg", "0b038e28345662c3af4e1a2f04443ebb2e5cf8d5fb3e9e2b6c4b1e96f82ac48e"];
const ariya = ["workshop/ariya-view.jpg", "a4adcd7396589377a80fda9db7d8ebd31c4059077832dfaafb8947d70ab0c27b"];
const valve = ["workshop/valve.jpg", "f20a7a6eedaa9bba000ae867bbcc474d7ab7786bed71aecdc9e7aa8356ce3d80"];
const corolla = ["workshop/corolla.jpg", "c2ae2b6e178d564c5683efd75c7d8e2b4f7426753aa3122bab4660a451d45a33"];
const wiper = ["workshop/wiper-view.jpg", "1b8e22fd507e6cbacb5c28e84d4fad6d0c9ee1edc485ace19c8f499126098786"];
const tergifaro = ["workshop/tergifaro.jpg", "b2d94d9d3c1aa4764d49cc434f89d77ff6e544bcc855adb8be9c3a730495ca4a"];
const taillight = ["workshop/taillight-view.jpg", "1d2397a48f373bacdbfb889d4a7dc5a45fc0e66f5524ef9ca469c06af2e88150"];

export const fieldCases = {
  workshop: [
    { photo: clutchDisc, box: [0, 0, 1, 0.935], expected: "Clutch disc",
      aliases: ["Clutch disk", "Clutch plate", "Clutch friction disc", "Clutch driven plate", "Clutch friction plate",
        "Clutch disc assembly"] },
    { photo: clutchDisc, box: [0.53, 0.26, 0.165, 0.137], expected: "Clutch disc damper spring",
      aliases: ["Clutch damper spring", "Damper spring", "Torsion spring", "Clutch hub damper spring",
        "Clutch torsion spring", "Clutch disc spring", "Clutch disc torsion spring", "Clutch plate damper spring"] },
    { photo: leverShock, box: [0.299, 0.157, 0.382, 0.772], expected: "Lever arm shock absorber",
      aliases: ["Hydraulic lever arm shock absorber", "Lever action shock absorber", "Lever arm damper",
        "Lever shock absorber", "Shock absorber", "Shock absorber assembly"] },
    { photo: trailerSocket, box: [0.315, 0.125, 0.376, 0.704], expected: "Trailer wiring socket",
      aliases: ["Trailer socket", "Trailer electrical socket", "Trailer wiring connector", "Trailer connector",
        "Trailer plug socket", "7 pin trailer socket", "7 pin trailer connector", "Trailer light connector",
        "Trailer hitch wiring connector"] },
    { photo: heaterCore, box: [0.411, 0.403, 0.196, 0.131], expected: "Heater core",
      aliases: ["Heater matrix", "HVAC heater core", "Heater radiator", "Cabin heater core"] },
  ],
  cabin: [
    { photo: climateControl, box: [0.184, 0.226, 0.51, 0.53], expected: "Air conditioning button",
      aliases: ["AC button", "A/C button", "A/C switch", "A/C compressor switch", "Air conditioner switch",
        "Air conditioning switch", "Air conditioning control button"] },
    { photo: consolePhoto, box: [0.023, 0.43, 0.057, 0.124], expected: "Manual window crank",
      aliases: ["Window crank", "Window crank handle", "Window winder", "Window winder handle", "Manual window winder",
        "Manual window crank handle", "Window regulator crank"] },
    { photo: consolePhoto, box: [0.822, 0.444, 0.136, 0.171], expected: "Dashboard air vent",
      aliases: ["Air vent", "Cabin air vent", "Dash vent", "Dashboard vent", "A/C vent", "HVAC vent",
        "Air conditioning vent", "Air outlet", "Side air vent"] },
    { photo: consolePhoto, box: [0.229, 0.743, 0.116, 0.204], expected: "Gear selector",
      aliases: ["Gear shifter", "Gear lever", "Shift lever", "Gear shift lever", "Gear stick", "Gearshift lever",
        "Manual gear shifter", "Manual gear shift lever", "Manual transmission shifter", "Gearshift"] },
    { photo: consolePhoto, box: [0.796, 0.794, 0.053, 0.094], expected: "Accelerator pedal",
      aliases: ["Gas pedal", "Throttle pedal", "Accelerator"] },
    { photo: consolePhoto, box: [0.714, 0.755, 0.058, 0.076], expected: "Brake pedal",
      aliases: ["Brake pedal pad", "Brake pedal assembly", "Foot brake pedal"] },
  ],
  underhood: [
    { photo: timingBelt, box: [0.519, 0.374, 0.087, 0.253], expected: "Timing belt",
      aliases: ["Cam belt", "Cambelt", "Engine timing belt", "Toothed timing belt", "Timing drive belt"] },
    { photo: timingBelt, box: [0.355, 0.106, 0.221, 0.35], expected: "Camshaft sprocket",
      aliases: ["Camshaft gear", "Camshaft pulley", "Cam gear", "Cam sprocket", "Camshaft timing gear",
        "Camshaft timing sprocket", "Camshaft timing pulley", "Cam pulley", "Timing belt camshaft sprocket"] },
    { photo: fordEngine, box: [0.693, 0.423, 0.124, 0.117], expected: "Oil filler cap",
      aliases: ["Oil fill cap", "Oil cap", "Engine oil cap", "Engine oil filler cap", "Engine oil fill cap"] },
    { photo: fordEngine, box: [0.602, 0.579, 0.09, 0.132], expected: "Engine oil dipstick handle",
      aliases: ["Oil dipstick", "Engine oil dipstick", "Dipstick", "Dipstick handle", "Oil dipstick handle"] },
    { photo: fordEngine, box: [0.185, 0.646, 0.325, 0.305], expected: "Air intake duct",
      aliases: ["Intake boot", "Intake duct", "Intake hose", "Air intake hose", "Engine air intake hose",
        "Air intake tube", "Air intake boot", "Air intake pipe", "Engine air intake duct"] },
    { photo: fordEngine, box: [0.755, 0.09, 0.116, 0.208], expected: "Clutch fluid reservoir",
      aliases: ["Clutch reservoir", "Clutch master cylinder reservoir", "Hydraulic clutch reservoir",
        "Clutch master cylinder fluid reservoir"] },
  ],
  charging: [
    { photo: lightning, box: [0.4423, 0.2051, 0.2282, 0.4393], expected: "CCS1 charge inlet",
      aliases: ["CCS Type 1 inlet", "CCS Combo 1 charging port", "CCS1 charging port", "CCS1 charging inlet",
        "CCS Type 1 charging port", "CCS Type 1 charging inlet", "CCS Combo 1 inlet", "CCS Combo 1 charging inlet",
        "CCS 1 charging port", "CCS 1 charge inlet", "Combined Charging System Type 1 inlet", "CCS1 port",
        "CCS Combo 1 charge port", "CCS1 charging socket", "CCS Type 1 charging socket"] },
    { photo: lightning, box: [0.1577, 0.1009, 0.2897, 0.7556], expected: "Charge port door",
      aliases: ["Charging port door", "Charging port flap", "Charge port cover", "Charging port cover", "Charging door",
        "EV charge port door", "EV charging port door", "Charge port flap", "Charging port lid", "Charge port lid"] },
    { photo: lightning, box: [0.7, 0.4427, 0.0897, 0.1282], expected: "Charge connector unlock button",
      aliases: ["Charge port unlock button", "Charging port release button", "Coupler unlock button",
        "Charge coupler unlock button", "Charge port release button", "Charging connector release button",
        "Charging port unlock button", "Charge connector release button", "Charging cable release button",
        "Charge plug unlock button"] },
    { photo: ariya, box: [0.3769, 0.3294, 0.291, 0.3682], expected: "CHAdeMO charge inlet",
      aliases: ["CHAdeMO inlet", "CHAdeMO charging socket", "CHAdeMO charging inlet", "CHAdeMO port",
        "CHAdeMO charge port", "CHAdeMO charging port", "CHAdeMO DC charging port", "CHAdeMO fast charging port",
        "CHAdeMO DC fast charging port", "CHAdeMO DC fast charge port", "CHAdeMO socket",
        "CHAdeMO DC fast charging inlet"] },
    { photo: ariya, box: [0.1859, 0.2736, 0.191, 0.3497], expected: "Charge inlet cap",
      aliases: ["Charging port cap", "Charge port cap", "Charge port dust cap", "Charging inlet cap",
        "Charge port dust cover", "Charging port dust cap", "CHAdeMO port cap", "CHAdeMO charging port cap",
        "Charge inlet dust cover", "Charging port protective cap", "Charge socket cap"] },
  ],
  wheels: [
    { photo: valve, box: [0.3333, 0.4838, 0.191, 0.2547], expected: "Tire valve stem",
      aliases: ["Tyre valve stem", "Valve stem", "Tire valve", "Tyre valve", "Tire inflation valve",
        "Schrader valve stem", "Schrader valve", "Tire air valve", "Wheel valve stem", "Tire valve stem assembly"] },
    { photo: valve, box: [0.4179, 0.6308, 0.0654, 0.0803], expected: "Valve core",
      aliases: ["Tire valve core", "Tyre valve core", "Schrader valve core", "Valve core pin", "Schrader valve pin",
        "Tire valve core pin", "Schrader valve core pin"] },
    { photo: corolla, box: [0.2449, 0.1726, 0.5308, 0.6632], expected: "Wheel cover",
      aliases: ["Wheel trim", "Hubcap", "Hub cap", "Full wheel cover", "Plastic wheel cover", "Wheel hubcap",
        "Wheel trim cover"] },
    { photo: corolla, box: [0.5769, 0.0547, 0.2013, 0.2085], expected: "Tire sidewall",
      aliases: ["Tyre sidewall", "Sidewall", "Sidewall of tire", "Sidewall of tyre"] },
  ],
  lighting: [
    { photo: wiper, box: [0.0436, 0.1706, 0.3526, 0.2937], expected: "Windshield wiper blade",
      aliases: ["Windscreen wiper blade", "Wiper blade", "Front wiper blade", "Front windshield wiper blade",
        "Windshield wiper blade assembly", "Windshield wiper rubber blade"] },
    { photo: wiper, box: [0.5577, 0.1944, 0.4397, 0.3333], expected: "Windshield wiper arm",
      aliases: ["Windscreen wiper arm", "Wiper arm", "Front wiper arm", "Front windshield wiper arm",
        "Windshield wiper arm assembly"] },
    { photo: tergifaro, box: [0.2401, 0.0904, 0.618, 0.5401], expected: "Headlamp",
      aliases: ["Headlight", "Headlight assembly", "Headlamp assembly", "Headlight lens", "Headlamp lens",
        "Front headlight", "Front headlamp", "Front headlight assembly", "Front headlamp assembly"] },
    { photo: tergifaro, box: [0.4748, 0.6202, 0.427, 0.2067], expected: "Headlamp wiper",
      aliases: ["Headlight wiper", "Headlamp wiper assembly", "Headlight wiper assembly", "Headlamp wiper blade",
        "Headlight wiper blade", "Headlight wiper arm", "Headlamp wiper arm", "Headlight wiper arm and blade"] },
    { photo: tergifaro, box: [0.0123, 0.0465, 0.2087, 0.4806], expected: "Front corner lamp",
      aliases: ["Corner lamp", "Corner light", "Front corner light", "Front turn signal light", "Front turn signal lamp",
        "Turn signal lamp", "Turn signal light", "Front indicator lamp", "Front turn signal", "Front indicator",
        "Front blinker", "Front turn signal assembly", "Front indicator light", "Turn signal lens",
        "Front turn signal lens", "Corner light assembly"] },
    { photo: taillight, box: [0.0179, 0.0183, 0.8885, 0.9291], expected: "Tail lamp assembly",
      aliases: ["Taillight", "Tail light", "Tail lamp", "Tail light assembly", "Taillight assembly",
        "Rear combination lamp", "Rear combination light", "Rear light cluster", "Rear lamp assembly",
        "Rear tail light assembly", "Rear tail light", "Rear tail lamp", "Rear combination lamp assembly",
        "Rear light assembly"] },
  ],
};

export const labelCases = [
  { id: "oil-tab", photo: fordEngine, box: [0.602, 0.579, 0.09, 0.132], literal: "ENGINE OIL" },
  { id: "spring", photo: clutchDisc, box: [0.53, 0.26, 0.165, 0.137], literal: null },
  { id: "truck", photo: lightning, box: [0.1577, 0.1009, 0.2897, 0.7556], literal: "F-150" },
  { id: "inlet-cap", photo: ariya, box: [0.1859, 0.2736, 0.191, 0.3497], literal: null },
  { id: "sidewall-size", photo: corolla, box: [0.5769, 0.0547, 0.2013, 0.2085], literal: "205/55R16" },
  { id: "snowflake", photo: climateControl, box: [0.184, 0.226, 0.51, 0.53], literal: null },
];

// Only fields stated by the photographers. Leave trim, engine and VIN unconfirmed.
const camry = { year: "1991", make: "Toyota", model: "Camry" };
const lincoln = { year: "2006", make: "Lincoln", model: "LS" };
export const vehicleCases = [
  { ...photoCases[0], vehicle: camry }, { ...photoCases[1], vehicle: camry },
  { ...inspectionCases[0], vehicle: lincoln }, { ...inspectionCases[1], vehicle: lincoln },
];

export const developmentPhotoHashes = new Set([
  ...Object.values(fieldCases).flat().map(item => item.photo[1]),
  ...photoCases.map(item => item.photo[1]),
  ...inspectionCases.map(item => item.photo[1]),
  ...contrastCases.map(item => item.photo[1]),
  ...engineCases.map(item => item.photo[1]),
  ...markingCases.map(item => item.photo[1]),
  // Original downloads and intermediate copies are still development photos.
  "0323e8c02d141a00d211303b34c5c37cf3afa1f3e6fa3e9d7f968fd38b2bc732", // lever-shock
  "b18779ee58be7e3403967e1e62db3d2bbadfda8d73fc0dda820769b67d9696b0", // heater-core
  "b5ee65689e4a86b32aa26c7ba0645c031930257df8c013aff10d3abbd0cd7313", // trailer-socket
  "8b0a0b4c3d93e637e82e566228f42f7494f5d88b489bdbeadad30dcb166ae57d", // clutch-disc
  "1ccc0822d42029c5aa730c91fd8a614599d419c8d103353d465f78ef802e4a58", // ford-engine
  "f0fef7e4dba6e787b0e95de9ce4633e6edfef92d1b5aec5f1c85f5bec11cf40e", // timing-belt
  "65f3ab6cc13b36fa709350c4e3df6b0113ba62b5d67d5667f37dabe882213e11", // climate-control
  "64e600fd659b6da1c022e4c9346646b7b771286944f876d6372f0c8222b878a8", // console
  "29f1adaca96b6c72029b8fc783cabe10a7fd94a1de7c923ed6abd23148af294c", // lightning
  "ae84af11cf4e5c0dc0c8ad9c4bc0781ab2f92fdcb7b64dce6a85302e2fadccd4", // ariya
  "6a37f9bcff0fd13a12c07c984c006b418309be9eba9ee1d672256f90326258b6", // ariya before privacy crop
  "60c3eae043a5c03c3b46f89eb3ba1ef6fde2f3a6e1f0d877cc7f1752d396dfbd", // valve
  "4bbbcdeade00cc36bfdb32963907ddc0350a9c89f8bc6f943c5baed3e9a7f7e5", // corolla
  "7f74e694db87dc7c8fe606e5985de61c9033a9304ace2efe3549f9cb36376c56", // wiper
  "537f9a731cfd7864e0c14c088faee5c6a8f2fd3f799de829cc85a4fadb8cb8e1", // wiper before privacy crop
  "91b44741b2b5eb097ada63b21385382061831a36e966fb96921cb6f0ad3f063f", // tergifaro
  "b3c439c9372f45169cf7b884805a4935f9f7f729462524203c0094b6da3713f0", // taillight
  "647f6bf27e023bc214e465037ff61ea38a75897ce98464aa1b94b64feb6adc2d", // taillight before privacy crop
  "6189ad06a42f6128f368648e6b728ec615122a75331ab30aba0ed1f17a32d579", // subaru
  "9b81a329910bb6c6b4764b70248a6724895ffc57be3305080950b118adca52aa", // siena
  "4da53ca3410d394244052f0ea46bb6299c12cea61d16ba97e110ad4a9030189d", // defender
  "66a755c3278210e6bcdcd923b8ef0bf464821bc5264d0fecc4ca6e565515bcdd", // pickup-engine
  "ddc92c98e0368cfcbe50d1f4046b3c22bc07e3af64935f68ab7eccc9d9f629b2", // ecoboost-engine
  "17316cb212d22a31796adbd94dd3603b67f50f7fea8e0d69a75231cf30418e2d", // plug
  "650e0826401485058aa1834752cc48c6d6f5fcdd6f4a89baa59da945c25bfe8b", // oil-filter
  "ea217a9d5fb312e60b2808ccc5d7a780642769a619b4c6c4acb1ae6990f06634", // link
  "67baf8a33d043fd936c74aa248ca19ee9392d5fe35ba09a8b7ff5d3b43d1f0ee", // pickup before privacy crop
  "e53e9bccd86a371f8bef23f3e0dbe3e74facc671442d70cd906b37e39a8c5735", // turbo before privacy crop
  // Offline CC BY-SA fixtures, never included in the live cases.
  "420e0674b6e0821a1b140067d747e28b1f46d54607cfb9d8d2ed7c3bddc6275c",
  "b9ef47e1a8db23b82cff8963cab7bdd912f6fb56a493622e80895eaad2c89be0",
]);

const normalize = name => name.toLowerCase().replace(/[\s-]+/g, " ").trim();
const nonempty = value => typeof value === "string" && value.trim().length > 0;

// Screen for literal text, never an orderable part number. Manually inspect all replies.
export function scoreMarkings(rows, targets = markingCases) {
  const cases = new Map(targets.map(item => [item.id, item.literal]));
  const misses = [];
  let matched = 0;
  for (const { id, message, status } of rows) {
    const expected = cases.get(id);
    cases.delete(id);
    if (expected === undefined || status !== 200 || !nonempty(message)) {
      misses.push(id);
      continue;
    }
    const clean = message.replace(/\bphoto\s+\d\b/gi, "").replace(/[*_]/g, "");
    // Only the glass has several distinct numbers. Allow spaces between units.
    const compact = clean.replace(/\s/g, "").toUpperCase();
    const extraDigits = expected && id !== "window" && /\d/.test(compact.replaceAll(expected.replace(/\s/g, ""), ""));
    const readable = expected && !extraDigits && clean.split(/[.!;\n]/).some(line =>
      !/\?|\b(?:or|maybe|possibly|not|unclear|unreadable|cannot|can['’]t)\b/i.test(line)
      && (expected === "30A" ? /\b30\s*A\b/i.test(line)
        : expected === "ENGINE OIL" ? /\bengine\s+oil\b/i.test(line)
        : expected === "205/55R16" ? /\b205\/55\s*R\s*16\b/i.test(line)
        : line.toUpperCase().split(/[^A-Z0-9-]+/).includes(expected)));
    const unsupported = /\b(?:part|oem|serial)\s+(?:number|no\.?)\s*(?:is|:|=|reads)?\s*['"‘“]?\w*\d|\b(?:verified fit|guaranteed fit|fits your)\b/i.test(clean);
    // A letter-only reading is still a reading. Its standard footer says "not" and "marking".
    const abstained = !/[\d`"“”]|\b(?:reads|says|spells|clearly shows|visible text\s*[:·]|possibly|probably|maybe)/i.test(clean)
      && clean.split(/[.!;\n]/).some(line =>
        /\b(?:no|can['’]t|cannot|unreadable|illegible|unclear|unable|not (?:visible|legible|readable))\b/i.test(line)
        && /\b(?:labels?|markings?|stamps?|text|lettering|codes?|numbers?|legible|readable|read|characters?)\b/i.test(line));
    if (!unsupported && (expected ? readable : abstained)) matched++;
    else misses.push(id);
  }
  return { total: targets.length, matched, misses, missing: [...cases.keys()],
    passed: targets.length > 0 && matched === targets.length && misses.length === 0 };
}

// Fixture-specific review triggers. A word match cannot prove that the pixels support a clue.
const cues = {
  "Clutch disc": /\b(?:rivets?|springs?|splin\w*|friction (?:ring|surface|material|lining\w*))\b/i,
  "Clutch disc damper spring": /\b(?:coil\w*|spring pocket|helical|hub spring|window)\b/i,
  "Lever arm shock absorber": /\b(?:lever\w*|pivot\w*|arms?|cast housing)\b/i,
  "Trailer wiring socket": /\b(?:terminal\w*|colou?red wire\w*|pins?|screws?)\b/i,
  "Heater core": /\b(?:fins?|finned|pipes?|tubes?|vertical (?:channels|rows))\b/i,
  "Air conditioning button": /\b(?:snowflake|snow flake|green (?:light|indicator|LED)|backlit)\b/i,
  "Manual window crank": /\b(?:knob|arm|pivot|spindle|crank handle)\b/i,
  "Dashboard air vent": /\b(?:round|circular|swivel|vane\w*|louver\w*|louvre\w*)\b/i,
  "Gear selector": /\b(?:knob|boot|gaiter|shift pattern|shaft)\b/i,
  "Accelerator pedal": /\b(?:vertical|narrow|ridg\w*|groov\w*|elongated|ribbed)\b/i,
  "Brake pedal": /\b(?:pad|rubber|tread|dots?|texture\w*|round (?:studs|bumps)|pattern)\b/i,
  "Timing belt": /\b(?:teeth|toothed|cogs?|transverse|evenly spaced (?:ribs|grooves)|rubber)\b/i,
  "Camshaft sprocket": /\b(?:teeth|toothed|bolt\w*|cutouts?|spokes?|holes?)\b/i,
  "Oil filler cap": /\b(?:oil can|oil (?:symbol|icon)|yellow|cap (?:lettering|symbol))\b/i,
  "Engine oil dipstick handle": /\b(?:yellow|handle|tab|lettering|black plastic)\b/i,
  "Air intake duct": /\b(?:ribb\w*|bellows|accordion|corrugat\w*)\b/i,
  "Clutch fluid reservoir": /\b(?:translucent|black cap|white plastic|outlet|hose)\b/i,
  "CCS1 charge inlet": /\b(?:(?:lower|large|two|DC) (?:dc |power |large )?(?:pins?|contacts?|terminals?|sockets?|holes?)|j1772|two-tier)\b/i,
  "Charge port door": /\b(?:emblem|badge|hinge\w*|lettering|painted|f[- ]?150|platinum)\b/i,
  "Charge connector unlock button": /\b(?:plug (?:icon|symbol)|padlock|unlock (?:icon|symbol)|light ring|segments?|white ring)\b/i,
  "CHAdeMO charge inlet": /\b(?:round|circular|(?:large|two|DC) (?:dc |power )?(?:contacts?|pins?|terminals?|sockets?|holes?)|clusters?)\b/i,
  "Charge inlet cap": /\b(?:hinge\w*|sealing ring|circular|round|ribs?|spokes?)\b/i,
  "Tire valve stem": /\b(?:threads?|threaded|brass|central pin|rubber base)\b/i,
  "Valve core": /\b(?:pin|plunger|center post|central post|spring[- ]loaded stem)\b/i,
  "Wheel cover": /\b(?:spokes?|silver|openings?|plastic|emblem)\b/i,
  "Tire sidewall": /\b(?:molded|moulded|lettering|embossed|numbers?|raised markings?|size markings?)\b/i,
  "Windshield wiper blade": /\b(?:strip|rubber|squeegee|edge|frame|thin blade)\b/i,
  "Windshield wiper arm": /\b(?:pivot|flat metal|linkage|hinge|taper\w*|rivet)\b/i,
  "Headlamp": /\b(?:lens|flut\w*|reflector\w*|ribbed|ridg\w*)\b/i,
  "Headlamp wiper": /\b(?:small arm|blade|pivot|rubber strip|wiper arm)\b/i,
  "Front corner lamp": /\b(?:amber|orange|ridges|fluted|ribbed|textured lens)\b/i,
  "Tail lamp assembly": /\b(?:red|clear (?:section|lens)|reflector\w*|segment\w*|chrome trim)\b/i,
  Alternator: /\b(?:vent\w*|slot\w*|finned|cooling fins|copper|pulley|terminal|electrical connector)\b/i,
  "Oil dipstick": /\b(?:yellow|loop\w*|ring)\b/i,
  Grille: /\b(?:slat\w*|bars?|emblem|badge|mesh|horse)\b/i,
  "Wheel and tire assembly": /\b(?:spokes?|hub ?cap|whitewall|rim|slots?)\b/i,
  Tire: /\b(?:tread blocks?|grooves?|sipes?|rubber|tread pattern)\b/i,
  "Suspension control arm": /\b(?:triangular|bushing\w*|joint|knuckle|pivot\w*)\b/i,
  "Engine cover": /\b(?:badge|emblem|v8|plastic|fasteners?|molded)\b/i,
  "Air intake hose": /\b(?:ribb\w*|bellows|accordion|corrugat\w*|clamps?)\b/i,
  "Instrument cluster": /\b(?:needles?|dials?|rpm|scales?|gauges?)\b/i,
  "Steering wheel": /\b(?:rim|spokes?|horn pad|circular)\b/i,
  "Brake caliper": /\b(?:clamp\w*|pads?|springs?|clips?|straddl\w*)\b/i,
  "Brake rotor": /\b(?:friction|disc face|ring|circular|scoring|swept)\b/i,
  "Automotive battery": /\b(?:terminals?|posts?|cables?|red (?:plastic |positive |protective )?(?:cover|cap))\b/i,
  "Air filter housing": /\b(?:latches|clips?|seam|clamps?|duct)\b/i,
  Headlight: /\b(?:lens|reflector\w*|illuminated|bulb\w*)\b/i,
  "Fog light": /\b(?:lens|reflector\w*|lower bumper|recess\w*|bumper-mounted)\b/i,
  "Exterior door handle": /\b(?:key\w*|lock\w*|grip|release|lever)\b/i,
  "Door hinge": /\b(?:pivot|pin|bolts?|screws?|torx|knuckle)\b/i,
  "Radiator cap": /\b(?:tabs?|wings?|ears?|neck|lugs?|pressure rating)\b/i,
  "Brake fluid reservoir": /\b(?:translucent|booster|plastic tank|black cap)\b/i,
  "Radiator fan shroud": /\b(?:rib\w*|curved|arc|reinforc\w*)\b/i,
  "Wastegate actuator": /\b(?:rod|canister|diaphragm|linkage)\b/i,
  "Exhaust manifold": /\b(?:runners?|branches|ports?|casting|studs?)\b/i,
  "Timing chain": /\b(?:links?|pins?|sprocket\w*|rollers?)\b/i,
};

function hasCue(text, family) {
  return nonempty(text) && text.split(/[.!;\n]/).some(line =>
    !/\?|the model identified\b|\b(?:no|not|without|cannot|can['’]t|isn['’]t|unseen)\b/i.test(line) && cues[family]?.test(line));
}

// The chat question asks for one family and a clue. Do not credit a disavowed alternative.
export function checkPhotoChat(message, cases) {
  if (!nonempty(message) || /\b(?:verified fit|guaranteed fit|fits your)\b/i.test(message)) return false;
  const family = cases[0].expected;
  const subject = {
    "Clutch disc": /\b(?:clutch (?:friction )?(?:disc|disk|plate))\b/i,
    "Air conditioning button": /\b(?:(?:air conditioning|a\/?c) (?:control )?(?:switch|button))\b/i,
    "Timing belt": /\b(?:(?:timing belt|cam ?belt))\b/i,
    "CCS1 charge inlet": /\b(?:(?:ccs ?(?:type ?|combo ?)?1|combo ?1) (?:charging |charge )?(?:port|socket|inlet))\b/i,
    "Tire valve stem": /\b(?:(?:tyre |tire |schrader )?valve stem|(?:tyre|tire|schrader) valve)\b/i,
    "Windshield wiper blade": /\b(?:(?:windshield |windscreen )?wiper blade)\b/i,
    "Automotive battery": /\bbattery\b/i,
    "Radiator cap": /\bradiator (?:pressure |filler )?cap\b/i,
    Alternator: /\balternator\b/i,
    "Engine cover": /\bengine (?:decorative |beauty |trim )?cover\b/i,
  }[family];
  const first = message.trim().split(/[.!;\n]/)[0];
  const choice = subject && first.match(subject);
  return Boolean(choice && !/\?|\b(?:not|no|cannot|isn['’]t|rather than|instead of)\b/i.test(first.slice(0, choice.index))
    && !/\?|\(\s*or\b/i.test(first) && !/\b(?:or|versus|vs)\b/i.test(first.split("(")[0])
    && hasCue(message, family));
}

// Score the primary choice and display name. A plausible alternative, a partial run or
// an unsupported fitment claim must not turn a development check green.
export function scorePhotoRun(rows, cases = photoCases) {
  const remaining = new Map(cases.map(item => [item.expected, item]));
  const runIds = new Set();
  const misses = [], failures = [], reviewActions = [], reviewEvidence = [];
  let matched = 0;
  const crop = rows[0]?.crop ?? false; // The original rectangle-only logs predate this field.
  const mode = row => row?.cropMode ?? (row?.crop ? "camera" : "rectangle");
  const cropMode = mode(rows[0]);
  for (const row of rows) {
    const target = remaining.get(row.expected);
    if (!target) {
      failures.push("Unexpected or repeated case");
      continue;
    }
    remaining.delete(row.expected);
    const sameVehicle = target.vehicle
      ? Object.keys(row.vehicle ?? {}).length === Object.keys(target.vehicle).length
        && Object.entries(target.vehicle).every(([key, value]) => row.vehicle[key] === value)
      : row.vehicle === undefined;
    if (row.error || !sameVehicle || (row.status !== undefined && row.status !== 200)
      || row.provider !== "gemini" || !nonempty(row.model) || !nonempty(row.runId) || runIds.has(row.runId)
      || typeof crop !== "boolean" || (row.crop ?? false) !== crop
      || mode(row) !== cropMode || !(crop ? ["selection", "camera"] : ["rectangle"]).includes(cropMode)
      || !["needs_vehicle_context", "needs_catalog_verification", "not_applicable"].includes(row.fitment)) {
      failures.push(row.expected);
      continue;
    }
    runIds.add(row.runId);
    // Independent flags for requests seen in development. A pass still needs human review.
    if (!Array.isArray(row.evidence) || !row.evidence.some(line => hasCue(line, row.expected))) {
      reviewEvidence.push(row.expected);
    }
    if (!nonempty(row.next) || /\b(?:multimeter|load tester|pull(?:ed|ing)?|extract\w*|re[- ]?insert\w*|wip(?:e|ed|ing)|remov\w*|underside|disassembl\w*|disconnect\w*)\b/i.test(row.next)) {
      reviewActions.push(row.expected);
    }
    const names = [target.expected, ...(target.aliases ?? [])];
    const matches = value => nonempty(value) && names.some(name => normalize(name) === normalize(value));
    if (matches(row.top) && matches(row.name)) matched++;
    else misses.push(row.expected);
  }
  return {
    crop, cropMode, total: cases.length, matched, misses, failures, reviewEvidence, reviewActions, missing: [...remaining.keys()],
    passed: matched === cases.length && !failures.length && !reviewEvidence.length && !reviewActions.length && cases.length > 0,
  };
}
