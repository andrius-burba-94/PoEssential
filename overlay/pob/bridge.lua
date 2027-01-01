-- Headless Path of Building bridge for the overlay.
-- Based on PoB Community's src/HeadlessWrapper.lua (v2.69.0, MIT licence). Runs inside PoB's
-- own LuaJIT (lua51.dll from the user's PoB install), with the PoB install folder as the
-- working directory. Never saves anything: OnExit / settings saving are never called.
--
-- The host sets BRIDGE_DIR before running this file. Requests are calls like
-- bridge.load(xml), each returning a JSON string.

package.path = "lua/?.lua;lua/?/init.lua;" .. package.path
package.cpath = ".\\?.dll;" .. package.cpath

dofile(BRIDGE_DIR .. "/_SimpleGraphic.def.lua")

-- A stand-alone Lua interpreter provides the command line as `arg`; PoB reads it.
arg = arg or {}

function GetVirtualScreenSize()
	return 1920, 1080
end

__callbackTable__ = {}
function runCallback(name, ...)
	if __callbackTable__[name] then
		return __callbackTable__[name](...)
	elseif __mainObject__ and __mainObject__[name] then
		return __mainObject__[name](__mainObject__, ...)
	end
end

-- Kept for pobProcessMod below: the sandbox takes the rest of the debug library away.
local getupvalue = debug.getupvalue

-- Sandbox. PoB only needs to read its own files to calculate; take away everything else
-- (security audit 2026-12-06): no commands, no native libraries, no network, no writing.
-- bridge.sandbox() lists what's still open, for the engine check.
do
	-- The one native module PoB uses here: loaded now, since nothing native can be afterwards.
	require("lua-utf8")
	local l_require, l_load, l_loadfile = require, load, loadfile
	local open = io.open

	-- Text only: LuaJIT doesn't check bytecode, so a crafted chunk could do anything.
	function load(chunk, name, _, env)
		if env == nil then return l_load(chunk, name, "t") end
		return l_load(chunk, name, "t", env)
	end
	loadstring = load
	function loadfile(path, _, env)
		if env == nil then return l_loadfile(path, "t") end
		return l_loadfile(path, "t", env)
	end
	function dofile(path)
		return assert(loadfile(path))()
	end
	string.dump = nil

	-- require: modules already loaded or preloaded, and Lua files. LuaJIT's own loaders also take
	-- bytecode (the second) and native libraries (the third and fourth).
	package.loaders[2] = function(name)
		local tried = {}
		local file = name:gsub("%.", "/")
		for template in package.path:gmatch("[^;]+") do
			local path = template:gsub("%?", function() return file end)
			local fh = open(path, "rb")
			if fh then
				fh:close()
				return assert(loadfile(path))
			end
			tried[#tried + 1] = "\n\tno file '" .. path .. "'"
		end
		return table.concat(tried)
	end
	for i = #package.loaders, 3, -1 do
		package.loaders[i] = nil
	end
	package.cpath = ""

	-- The debug library reads other functions' locals: the real io.open below, for one.
	-- dkjson takes getmetatable from it, PoB traceback.
	debug = { traceback = debug.traceback, getmetatable = debug.getmetatable }
	package.loaded.debug = debug
	jit.attach = nil
	package.preload["jit.util"] = nil
	package.loaded["jit.util"] = nil
	package.preload["jit.profile"] = nil
	package.loaded["jit.profile"] = nil

	local blocked = { ffi = true, ["jit.util"] = true, ["jit.profile"] = true }
	function require(name)
		name = tostring(name)
		if blocked[name] or name:find("^socket") or name:find("^lcurl") or name:find("^ssl") then
			return nil
		end
		return l_require(name)
	end
	os.execute = nil
	io.popen = nil
	io.output = nil
	io.tmpfile = nil
	os.tmpname = nil
	package.loadlib = nil
	package.preload.ffi = nil
	package.loaded.ffi = nil
	local deny = function() return nil, "disabled in PoEssential" end
	os.remove = deny
	os.rename = deny
	os.exit = function() error("os.exit is disabled in PoEssential") end
	io.open = function(path, mode)
		mode = tostring(mode or "r")
		if mode:find("[wa+]") then
			return nil, "writing files is disabled in PoEssential"
		end
		return open(path, mode)
	end
end

dofile("Launch.lua")
__mainObject__.continuousIntegrationMode = false
runCallback("OnInit")
runCallback("OnFrame")
if __mainObject__.promptMsg then
	error("Path of Building failed to start: " .. tostring(__mainObject__.promptMsg))
end

local json = require("dkjson")
build = __mainObject__.main.modes["BUILD"]

-- PoB output keys the overlay shows (see BuildDisplayStats.lua).
local STAT_KEYS = {
	"FullDPS", "CombinedDPS", "TotalDPS", "TotalDot", "AverageHit", "WithPoisonDPS", "WithBleedDPS", "WithIgniteDPS",
	"Life", "LifeUnreserved", "EnergyShield", "Mana", "ManaUnreserved", "Ward", "TotalEHP",
	"FireResist", "ColdResist", "LightningResist", "ChaosResist",
	"FireResistOverCap", "ColdResistOverCap", "LightningResistOverCap", "ChaosResistOverCap",
	"EffectiveSpellSuppressionChance", "EffectiveBlockChance", "EffectiveSpellBlockChance",
	"Armour", "Evasion", "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt",
	"PhysicalMaximumHitTaken", "FireMaximumHitTaken", "ColdMaximumHitTaken", "LightningMaximumHitTaken", "ChaosMaximumHitTaken",
	"EffectiveMovementSpeedMod",
	-- Path of Building (PoE2) only; absent (and skipped) in PoE1.
	"Spirit", "SpiritUnreserved", "DeflectChance", "DeflectionRating", "EvadeChance",
}

-- Path of Building names a character without an ascendancy "None": that's no ascendancy.
local function realAscendancy(name)
	if name == nil or name == "None" then return nil end
	return name
end

local function finite(v)
	return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge
end

local function pick(output)
	local out = {}
	if not output then return out end
	for _, k in ipairs(STAT_KEYS) do
		local v = output[k]
		if finite(v) then
			out[k] = v
		end
	end
	if output.Minion and type(output.Minion.CombinedDPS) == "number" then
		out.MinionCombinedDPS = output.Minion.CombinedDPS
	end
	return out
end

local function encode(t)
	return json.encode(t)
end

--- The skill PoB calculates DPS for (the build's main skill), e.g. "Cyclone".
local function mainSkillName()
	local ok, name = pcall(function()
		local ms = build.calcsTab.mainEnv.player.mainSkill
		local ge = ms and ms.activeEffect and ms.activeEffect.grantedEffect
		return ge and ge.name or nil
	end)
	return ok and type(name) == "string" and name or nil
end

bridge = {}

-- The build's own main skill, as loaded: { group, index } (bridge.setDps changes it; this puts it back).
local ownMain

--- The active skills of the enabled skill groups, in PoB's order: { name, group, index }. A skill
--- the build has twice (the player's own Ice Shot and a mirage's) is listed twice.
local function activeSkills()
	local list = {}
	for gi, g in ipairs(build.skillsTab.socketGroupList or {}) do
		if g.enabled ~= false then
			for si, sk in ipairs(g.displaySkillList or {}) do
				local ge = sk.activeEffect and sk.activeEffect.grantedEffect
				local name = ge and ge.name
				if type(name) == "string" and name ~= "" then
					table.insert(list, { name = name, group = gi, index = si })
				end
			end
		end
	end
	return list
end

local function setMain(sk)
	local g = sk and (build.skillsTab.socketGroupList or {})[sk.group]
	if not g then return end
	build.mainSocketGroup = sk.group
	g.mainActiveSkill = sk.index
end

local function currentMain()
	local g = (build.skillsTab.socketGroupList or {})[build.mainSocketGroup]
	return g and { group = build.mainSocketGroup, index = g.mainActiveSkill or 1 } or nil
end

local function skillDps(output)
	local s = pick(output)
	return math.max(s.CombinedDPS or 0, s.MinionCombinedDPS or 0)
end

--- The skill of the list that does the most damage, or nil when none does any. Leaves PoB's main
--- skill as it was.
local function strongest(list)
	local before, best, most = currentMain(), nil, 0
	for _, sk in ipairs(list) do
		local g = build.skillsTab.socketGroupList[sk.group]
		local index = g.mainActiveSkill
		setMain(sk)
		local ok, dps = pcall(function() return skillDps((build.calcsTab:GetMiscCalculator())({}, false)) end)
		if ok and dps > most then best, most = sk, dps end
		g.mainActiveSkill = index
	end
	setMain(before)
	return best
end

--- Notes the loaded build's main skill. PoB's character import takes the group with the most gems,
--- which can be a skill without damage of its own (Projected Mirage, an aura): every item would then
--- change DPS by nothing. The skill that does the most damage is used instead.
local function settleMain()
	ownMain = currentMain()
	if skillDps(build.calcsTab.mainOutput) > 0 then return end
	local best = strongest(activeSkills())
	if not best then return end
	ownMain = best
	setMain(best)
	build.buildFlag = true
	runCallback("OnFrame")
end

--- Ways out of the sandbox that are open, by name: none, unless this file or LuaJIT changed.
-- The engine check (src/main/engineCheck.ts) runs this for every new PoB version.
function bridge.sandbox()
	local out = {}
	local function check(name, isOpen)
		local ok, res = pcall(isOpen)
		if ok and res then out[#out + 1] = name end
	end
	local function gives(f, ...) return (f(...)) ~= nil end
	check("debug", function() return debug.getupvalue or debug.getregistry or debug.getlocal or debug.sethook or require("debug") ~= debug end)
	check("commands", function() return os.execute or io.popen end)
	check("native libraries", function() return package.loadlib or package.cpath ~= "" or package.loaders[3] or package.loaded.ffi or require("ffi") or require("jit.util") end)
	check("native module", function()
		local old = package.cpath
		package.cpath = "./?.dll;./?.so"
		local ok, module = pcall(require, "lzip")
		package.cpath = old
		return ok and module
	end)
	-- Refused as bytecode, not merely as this bytecode.
	check("bytecode", function()
		local fn, err = loadstring("\27LJ\2")
		return fn or string.dump or not tostring(err):find("mode")
	end)
	check("bytecode in pieces", function()
		local parts = { "\27", "LJ\2" }
		local fn, err = load(function() return table.remove(parts, 1) end)
		return fn or not tostring(err):find("mode")
	end)
	check("writing", function()
		return gives(io.open, "sandbox-check.txt", "w") or gives(io.open, "sandbox-check.txt", "a") or gives(io.open, "Launch.lua", "r+") or io.output or io.tmpfile
	end)
	check("changing files", function() return gives(os.remove, "sandbox-check.txt") or gives(os.rename, "sandbox-check.txt", "sandbox-check2.txt") end)
	return encode({ ok = true, open = out })
end

function bridge.ping()
	return encode({ ok = true, version = launch and launch.versionNumber or "?" })
end

-- Guides imported from Build Planner files, Mobalytics or Maxroll name their uniques only
-- (<Item poessentialUnique="1">): fill in the mods from PoB's own unique list.
local uniqueByTitle
local function uniqueIndex()
	local main = __mainObject__.main
	local db = main and main.uniqueDB
	if not db then return nil end
	-- PoB loads its unique list over the first frames.
	local guard = 0
	while db.loading and guard < 5000 do
		runCallback("OnFrame")
		guard = guard + 1
	end
	if not uniqueByTitle then
		uniqueByTitle = {}
		for _, it in pairs(db.list) do
			local t = type(it.title) == "string" and it.title:lower() or nil
			if t and not uniqueByTitle[t] and type(it.raw) == "string" then uniqueByTitle[t] = it end
		end
		-- Guides from before the game renamed a unique have its old name (Infernoclasp, now Molten Tenet).
		for old, now in pairs(type(data) == "table" and data.renamedUniques or {}) do
			uniqueByTitle[old:lower()] = uniqueByTitle[old:lower()] or uniqueByTitle[now:lower()]
		end
	end
	return uniqueByTitle
end

local function xmlUnescape(s)
	return (s:gsub("&lt;", "<"):gsub("&gt;", ">"):gsub("&quot;", '"'):gsub("&apos;", "'"):gsub("&#39;", "'"):gsub("&amp;", "&"))
end
local function xmlEscape(s)
	return (s:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"))
end

-- Names of the uniques the last load filled in from PoB's list (lower case): their text is the
-- list's, so a change to the list changes them (the patch impact report needs to know).
local filledUniques = {}
-- What the guide itself says about those uniques, by item id (see guideExtras).
local filledExtras = {}

-- The lines of a guide's unique that PoB's list can't know: quality, sockets and the runes in
-- them, an anoint or other enchant, corruption. PoB reads them anywhere in the text, so they go
-- after the list's own lines and its "Implicits: n" count stays right.
local function guideExtras(body)
	local out = {}
	for line in xmlUnescape(body):gmatch("[^\r\n]+") do
		if line:match("^Quality: %d+$") or line:match("^Sockets: [S ]+$") or line:match("^Rune: ") or line:match("^{enchant}") or line == "Corrupted" then
			out[#out + 1] = line
		end
	end
	return #out > 0 and ("\n" .. table.concat(out, "\n")) or ""
end

-- The name in a unique's text: the first line with something on it after "Rarity: UNIQUE". Line by
-- line, since one pattern for all of it took minutes on a long run of spaces (security scan 2026-12-30).
local function uniqueName(body)
	local _, at = body:find("Rarity: UNIQUE", 1, true)
	local rest = at and body:sub(at + 1)
	if not rest or not rest:find("^[ \t\r]*\n") then return nil end
	for line in rest:gmatch("[^\n]+") do
		local start = line:find("%S")
		if start then return line:match(".*%S", start) end
	end
	return nil
end

local function fillUniques(xml)
	filledUniques = {}
	filledExtras = {}
	if not xml:find('poessentialUnique="1"', 1, true) then return xml end
	local byTitle = uniqueIndex()
	if not byTitle then return xml end
	-- Item bodies are XML-escaped (no "<"), so [^<]* stays linear; a lazy (.-) took 75 s on
	-- 20,000 unclosed tags (security audit 2026-12-19).
	return (xml:gsub('(<Item id="%d+") poessentialUnique="1">([^<]*)</Item>', function(head, body)
		local name = uniqueName(xmlUnescape(body))
		local it = name and byTitle[name:lower()]
		if not it then return head .. ">" .. body .. "</Item>" end
		-- By its name in the list: that's what the item is called once PoB has read it.
		filledUniques[it.title:lower()] = true
		-- Some PoB versions keep the rarity line in the unique list's text, some don't.
		local raw = it.raw:match("^%s*Rarity:") and it.raw or ("Rarity: UNIQUE\n" .. it.raw)
		local extras = guideExtras(body)
		filledExtras[tonumber(head:match("%d+"))] = extras
		return head .. ">\n" .. xmlEscape(raw:gsub("%s+$", "") .. extras) .. "\n</Item>"
	end))
end

-- PoB's error popup text as one plain line: "Modules/ItemTools.lua:262: attempt to ...".
local function promptError(msg)
	if type(msg) ~= "string" then return nil end
	local plain = msg:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")
	return plain:match("In '%w+': ([^\n]+)") or plain:match("([^\n]*%S[^\n]*)")
end

--- Loads a build from PoB XML and returns its stats.
-- A build that fails to load leaves PoB with a half-made build that breaks every later load
-- (its Shutdown and Init throw), so the engine restarts PoB after one (see PobEngine.loadCharacter).
function bridge.load(xml)
	xml = fillUniques(xml)
	__mainObject__.promptMsg = nil
	__mainObject__.main:SetMode("BUILD", false, "overlay", xml)
	runCallback("OnFrame")
	local err = promptError(__mainObject__.promptMsg)
	build = __mainObject__.main.modes["BUILD"]
	if err or not build or not build.calcsTab or not build.calcsTab.mainOutput then
		return encode({ ok = false, error = "Path of Building couldn't load this build" .. (err and (": " .. err) or ".") })
	end
	settleMain()
	local s = build.spec
	return encode({
		ok = true,
		className = s and s.curClassName,
		ascendancy = realAscendancy(s and s.curAscendClassName),
		level = build.characterLevel,
		mainSkill = mainSkillName(),
		stats = pick(build.calcsTab.mainOutput),
	})
end

--- A character from the Path of Exile account API (the JSON Path of Building saves as
-- poe_api_response.json when it imports one), turned into PoB XML by this PoB's own importer,
-- the way its Import/Export tab does: passive tree and jewels, then items and skills. This PoB's
-- game data decides which skills come through. The build is left loaded; call bridge.load with
-- the XML before calculating with it.
function bridge.importAccountJson(json)
	local dkjson = require("dkjson")
	local data = type(json) == "string" and dkjson.decode(json) or nil
	local char = type(data) == "table" and data.character or nil
	if type(char) ~= "table" or type(char.passives) ~= "table" or type(char.equipment) ~= "table" then
		return encode({ ok = false, error = "That isn't a character download from your account." })
	end
	__mainObject__.main:SetMode("BUILD", false, "overlay")
	runCallback("OnFrame")
	local b = __mainObject__.main.modes["BUILD"]
	if not b or not b.importTab then
		return encode({ ok = false, error = "Path of Building couldn't start a new build." })
	end
	local ok, err = pcall(function()
		b.importTab:ImportPassiveTreeAndJewels(char)
		b.calcsTab:BuildOutput()
		b.importTab:ImportItemsAndSkills(char)
	end)
	if not ok then
		return encode({ ok = false, error = "Path of Building couldn't import the character: " .. tostring(err) })
	end
	runCallback("OnFrame")
	build = b
	ownMain = currentMain()
	return encode({ ok = true, xml = b:SaveDB("overlay") })
end

--- What the loaded build has (for checks and troubleshooting): items, skills, passives.
function bridge.describe()
	local out = { items = {}, skills = {}, mainSkill = mainSkillName(), nodes = 0 }
	local s = build.spec
	out.className = s and s.curClassName
	out.ascendancy = realAscendancy(s and s.curAscendClassName)
	for name, slot in pairs(build.itemsTab.slots) do
		local it = build.itemsTab.items[slot.selItemId]
		if it and not slot.nodeId then
			table.insert(out.items, {
				slot = name, name = it.name, rarity = it.rarity, base = it.base and it.base.name or nil,
				explicits = #(it.explicitModLines or {}), implicits = #(it.implicitModLines or {}),
			})
		end
	end
	for _, g in ipairs(build.skillsTab.socketGroupList or {}) do
		local gems = {}
		for _, gi in ipairs(g.gemList or {}) do
			table.insert(gems, gi.gemData and gi.gemData.name or ("?" .. tostring(gi.nameSpec)))
		end
		table.insert(out.skills, { label = g.label, enabled = g.enabled, gems = gems })
	end
	for _ in pairs(s and s.allocNodes or {}) do out.nodes = out.nodes + 1 end
	return encode(out)
end

--- Switches to the given sets (PoB ids), like choosing a loadout in PoB.
function bridge.setSets(specId, itemSetId, skillSetId, configSetId)
	if specId and build.treeTab.specList[specId] and specId ~= build.treeTab.activeSpec then
		build.treeTab:SetActiveSpec(specId)
	end
	if itemSetId and build.itemsTab.itemSets[itemSetId] and itemSetId ~= build.itemsTab.activeItemSetId then
		build.itemsTab:SetActiveItemSet(itemSetId)
	end
	if skillSetId and build.skillsTab.skillSets[skillSetId] and skillSetId ~= build.skillsTab.activeSkillSetId then
		build.skillsTab:SetActiveSkillSet(skillSetId)
	end
	if configSetId and build.configTab.configSets and build.configTab.configSets[configSetId] and configSetId ~= build.configTab.activeConfigSetId then
		build.configTab:SetActiveConfigSet(configSetId)
	end
	build.buildFlag = true
	runCallback("OnFrame")
	settleMain()
	return encode({ ok = true, mainSkill = mainSkillName(), stats = pick(build.calcsTab.mainOutput) })
end

--- Which DPS comparisons use. mode "full": every enabled skill group counts towards PoB's
--- Full DPS. mode "skill": only the named skill, as PoB's main skill (Full DPS off), or the
--- build's own main skill (see settleMain) when this loadout doesn't have it (found = false).
function bridge.setDps(mode, skillName)
	local skills = activeSkills()
	local names, seen, copies = {}, {}, {}
	for _, sk in ipairs(skills) do
		if not seen[sk.name] then
			seen[sk.name] = true
			table.insert(names, sk.name)
		end
		if mode == "skill" and sk.name == skillName then table.insert(copies, sk) end
	end
	for _, g in ipairs(build.skillsTab.socketGroupList or {}) do
		g.includeInFullDPS = mode == "full" and g.enabled ~= false and g.displaySkillList ~= nil and #g.displaySkillList > 0
	end
	local found = #copies > 0
	-- The build has it more than once: the one that does the most damage.
	setMain(#copies > 1 and strongest(copies) or copies[1] or ownMain)
	build.buildFlag = true
	runCallback("OnFrame")
	return encode({
		ok = true, mode = mode, found = found, mainSkill = mainSkillName(), skills = names,
		stats = pick(build.calcsTab.mainOutput),
	})
end

--- An item from its text, the way PoB's ItemsTab reads a pasted item.
local function parseItem(itemText)
	-- Two styles: newer PoB (PoE1 2.69, PoE2 0.24+) refuses constructor arguments, so create,
	-- then parse with :Item(raw), as its ItemsTab does. Older PoE2 PoB (0.23) parses in the
	-- constructor: new("Item", raw). The class says which: only the newer style has :Item.
	local cls = common and common.classes and common.classes.Item
	local methodStyle = cls ~= nil and type(rawget(cls, "Item")) == "function"
	return pcall(function()
		if methodStyle then return new("Item"):Item(itemText) end
		return new("Item", itemText)
	end)
end

--- What equipping an item (pasted item text) would do, per slot it fits.
function bridge.compare(itemText)
	local okItem, item = parseItem(itemText)
	if not okItem or not item then
		return encode({ ok = false, error = "Path of Building couldn't read this item: " .. tostring(item) })
	end
	if not item.base then
		return encode({ ok = false, error = "Path of Building doesn't know this item's base type." })
	end
	local itemsTab = build.itemsTab
	local calcFunc = build.calcsTab:GetMiscCalculator()
	local base = calcFunc({}, true)
	-- The weapon set PoB shows: PoB-PoE2 0.25+ keeps a number (1-3, PoE2 1.0 added a third set),
	-- older PoB and PoE1 PoB a useSecondWeaponSet flag.
	local activeSet = itemsTab.activeItemSet
	local weaponSet = activeSet and (tonumber(activeSet.weaponSet) or (activeSet.useSecondWeaponSet and 2)) or 1
	local results = {}
	-- Passive tree jewel sockets ("Jewel 61666") count when their passive is allocated. PoB only
	-- refreshes their inactive flag when its Items tab redraws, so refresh it as PoB's item
	-- tooltip does, and ask the tree itself.
	if type(itemsTab.UpdateSockets) == "function" then pcall(itemsTab.UpdateSockets, itemsTab) end
	local alloc = build.spec and build.spec.allocNodes or {}
	for slotName, slot in pairs(itemsTab.slots) do
		local active
		if slot.nodeId then
			active = alloc[slot.nodeId] ~= nil
		else
			-- Slots like Ring 3 or Graft 1 only exist for some builds; PoB hides them with shown().
			active = not slot.inactive
			if active and type(slot.shown) == "function" then
				local okShown, v = pcall(slot.shown)
				active = (not okShown) or (v and true or false)
			end
		end
		local okSlot = active
			and (not slot.weaponSet or slot.weaponSet == weaponSet)
			and itemsTab:IsItemValidForSlot(item, slotName)
		if okSlot then
			local current = itemsTab.items[slot.selItemId]
			local output = calcFunc({ repSlotName = slotName, repItem = item }, true)
			local req = {}
			for _, a in ipairs({ "Str", "Dex", "Int" }) do
				local need, have = output["Req" .. a], output[a]
				-- Only what this item changes: a shortfall the build already has (e.g. a guide
				-- build's own gear) isn't the item's fault.
				local baseNeed, baseHave = base["Req" .. a], base[a]
				local alreadyShort = baseNeed and baseHave and baseNeed > baseHave and need <= baseNeed and have >= baseHave
				if need and have and need > have and not alreadyShort then
					local src = output["Req" .. a .. "Item"]
					local from = src and (src.source == "Item" and src.sourceItem and src.sourceItem.name
						or src.source == "Gem" and src.sourceGem and src.sourceGem.nameSpec) or nil
					table.insert(req, { attr = a, need = need, have = have, from = from })
				end
			end
			table.insert(results, {
				slot = slotName,
				-- PoB names unnamed crafted items "New Item", and guide items are named after their
				-- base ("Gold Ring, Gold Ring"): show the base type instead.
				replacing = current and ((current.name and not current.name:find("^New Item") and current.title ~= current.baseName and current.name)
					or current.baseName or (current.base and current.base.name) or current.name) or nil,
				-- PoB's item type ("Dagger", "Shield"…): whether a hand holds a weapon or something else.
				replacingType = current and current.type or nil,
				replacingRarity = current and current.rarity or nil,
				replacingBase = current and (current.baseName or (current.base and current.base.name)) or nil,
				stats = pick(output),
				unmetRequirements = req,
			})
		end
	end
	return encode({ ok = true, item = item.name, itemType = item.type, mainSkill = mainSkillName(), base = pick(base), results = results })
end

-- ---- Passive tree (the Passive tree view runs these in its own PoB process) ----

-- OnlyImage (PoE2 1.0): the emblem in the middle of a group, a picture and not a passive (PoB draws it faintly behind the group).
local TREE_TYPES = { Normal = "n", Notable = "N", Keystone = "K", Mastery = "M", Socket = "J", ClassStart = "C", AscendClassStart = "A", OnlyImage = "I" }
--- The undo state right after the build loaded: "Reset" goes back to it.
local treeBase
--- The weapon set the build was loaded with (treeWeaponSet(0) goes back to it).
local treeBaseWeaponSet
--- The options the build was loaded with (see pickedOptions): { [node id] = effect id }.
local treeBaseOptions

local function nodeVisible(node, ascend, ascend2)
	if not node.x or not node.y or node.isProxy or (node.group and node.group.isProxy) then return false end
	if node.ascendancyName then return node.ascendancyName == ascend or node.ascendancyName == ascend2 end
	return true
end

--- PoE2's weapon set passives: PoB gives each allocated node an allocMode (0 a normal point,
-- 1 / 2 / 3 weapon set I / II / III). PoE1's PoB has no allocMode at all.
local function weaponSetsOn(spec)
	return spec.allocMode ~= nil
end

--- Keystones, jewel sockets and ascendancy passives always take normal points (PoB, like the game).
local function isGlobalNode(node)
	return node.type == "Keystone" or node.type == "Socket" or node.containJewelSocket or node.ascendancyName ~= nil
end

--- Weapon set points the build has (PoB: the quest points, plus "Passive Skill Points become
-- Weapon Set Skill Points"), and how many sets it can use (3 with "Gain an additional Weapon Set").
local function weaponSetLimits()
	local max = build.maxWeaponSets
	if type(max) ~= "number" then return nil end
	local out = build.calcsTab and build.calcsTab.mainOutput
	local extra = out and tonumber(out.PassivePointsToWeaponSetPoints) or 0
	local okCount, count = pcall(function() return build.itemsTab:GetWeaponSetCount(build.calcsTab.mainEnv and build.calcsTab.mainEnv.modDB) end)
	return { max = max + extra, count = okCount and count or 2 }
end

--- Points the spec uses (PoB's own count): { used, ascendancy } and, in PoE2, the weapon set
-- passives per set. A weapon set point buys a passive in every set, so normal = used minus those.
local function treePoints(spec)
	-- used, ascendancy, secondary ascendancy, sockets, then weapon sets I-III.
	local ok, used, ascUsed, _, _, ws1, ws2, ws3 = pcall(function() return spec:CountAllocNodes() end)
	if not ok then return nil end
	local out = { used = used, ascendancy = ascUsed }
	if weaponSetsOn(spec) and type(ws1) == "number" then
		ws2, ws3 = ws2 or 0, ws3 or 0
		out.weaponSets = { ws1, ws2, ws3 }
		out.normal = used - ws1 - ws2 - ws3
		local limits = weaponSetLimits()
		if limits then
			out.weaponSetMax = limits.max
			out.weaponSetCount = limits.count
		end
	end
	return out
end

--- The allocated weapon set passives: { ["1"] = { ids }, ["2"] = { ids } }, or nil if none.
local function weaponSetNodes(spec)
	if not weaponSetsOn(spec) then return nil end
	local sets, any = {}, false
	for id, node in pairs(spec.allocNodes) do
		local mode = type(id) == "number" and tonumber(node.allocMode) or 0
		if mode > 0 then
			local k = tostring(mode)
			sets[k] = sets[k] or {}
			table.insert(sets[k], id)
			any = true
		end
	end
	for _, list in pairs(sets) do table.sort(list) end
	return any and sets or nil
end

--- PoE2's "+5 to any Attribute" passives: the attribute each allocated one gives, for the tree's
-- colours. PoB keeps the choice as a node override (spec.hashOverrides[id], named Strength,
-- Dexterity or Intelligence; the build XML saves it as <AttributeOverride strNodes dexNodes
-- intNodes>) and copies it onto the allocated node. { str = { ids }, dex = …, int = … }, or nil
-- (PoE1 has no such passives; other choices, like Damage, are left out).
local ATTRIBUTE_KEYS = { Strength = "str", Dexterity = "dex", Intelligence = "int" }
local function attributeNodes(spec)
	local out, any = {}, false
	for id, node in pairs(spec.allocNodes) do
		if type(id) == "number" and node.isAttribute then
			local over = spec.hashOverrides and spec.hashOverrides[id]
			local key = ATTRIBUTE_KEYS[(over and over.dn) or node.dn]
			if key then
				out[key] = out[key] or {}
				table.insert(out[key], id)
				any = true
			end
		end
	end
	for _, list in pairs(out) do table.sort(list) end
	return any and out or nil
end

--- PoE2's passives that offer several options (Deadeye's Projectile Proximity Specialisation: Far
-- Shot or Point Blank): the one picked on each allocated passive, { ["node id"] = effect id }, or
-- nil when there's none. PoB keeps the pick as a node override and gives the node its text and mods.
local function pickedOptions(spec)
	local out, any = {}, false
	for id, node in pairs(spec.allocNodes) do
		local over = node.isMultipleChoiceVariant and spec.hashOverrides and spec.hashOverrides[id]
		if over and over.variantEffectId then
			out[tostring(id)] = over.variantEffectId
			any = true
		end
	end
	return any and out or nil
end

--- The option an unallocated passive gets when it's clicked: the one the build was loaded with, else
-- the first (PoB's default). nil for a passive without options.
local function defaultOption(spec, node)
	if not node.isMultipleChoiceVariant then return nil end
	local base = treeBaseOptions and treeBaseOptions[tostring(node.id)]
	if base then return base end
	local first = spec.tree.nodes[node.id] and spec.tree.nodes[node.id].options[1]
	return first and first.effectId
end

--- The node with one of its options picked, for a what-if: a copy, so the build's own node stays as
-- it is. The node itself when it offers no options, has that one already or doesn't have it.
local function withOption(spec, node, effectId)
	effectId = tonumber(effectId)
	if not node.isMultipleChoiceVariant or not effectId then return node end
	local over = spec.hashOverrides and spec.hashOverrides[node.id]
	if node.alloc and over and over.variantEffectId == effectId then return node end
	for _, option in ipairs(spec.tree.nodes[node.id].options) do
		if option.effectId == effectId then
			local copy = {}
			for k, v in pairs(node) do copy[k] = v end
			setmetatable(copy, getmetatable(node)) -- PoB keeps the id and position on the tree's node
			spec:ReplaceNode(copy, option)
			return copy
		end
	end
	return node
end

--- The weapon set PoB calculates with: its weapons, and that set's weapon set passives.
local function activeWeaponSet()
	local set = build.itemsTab and build.itemsTab.activeItemSet and build.itemsTab.activeItemSet.weaponSet
	return tonumber(set)
end

local function specState()
	local spec = build.spec
	local alloc = {}
	for id, node in pairs(spec.allocNodes) do
		if type(id) == "number" and nodeVisible(node, spec.curAscendClassName, spec.curSecondaryAscendClassName) then
			table.insert(alloc, id)
		end
	end
	table.sort(alloc)
	local okAttr, attributes = pcall(attributeNodes, spec)
	local okOpt, options = pcall(pickedOptions, spec)
	return {
		ok = true,
		attributes = okAttr and attributes or nil,
		options = okOpt and options or nil,
		treeVersion = spec.treeVersion,
		className = spec.curClassName,
		ascendancy = realAscendancy(spec.curAscendClassName),
		allocated = alloc,
		points = treePoints(spec),
		weaponSets = weaponSetNodes(spec),
		weaponSetsOn = weaponSetsOn(spec) or nil,
		activeWeaponSet = weaponSetsOn(spec) and activeWeaponSet() or nil,
		mainSkill = mainSkillName(),
		stats = pick(build.calcsTab.mainOutput),
	}
end

--- An art path as the tree view asks for it: "Art/2DArt/SkillIcons/passives/Life.png" -> without ".png".
local function artPath(path)
	if type(path) ~= "string" or path == "" then return nil end
	path = path:gsub("%.png$", ""):gsub("%.dds$", "")
	if not path:match("^Art/[%w_%-/ ']+$") then return nil end
	return path
end

--- PoE2 draws some links as arcs: { [lowId] = { [highId] = radius } }, the radius signed by the side
-- the arc bends to, as seen from lowId. The tree data gives an orbit on one end of the link; from the
-- other end the arc bends the other way.
local function linkCurves(spec)
	local curves = {}
	local radii = spec.tree and spec.tree.orbitRadii
	if not radii then return curves end
	for id, node in pairs(spec.nodes) do
		if type(id) == "number" and type(node.connections) == "table" then
			for _, c in pairs(node.connections) do
				local other = type(c) == "table" and tonumber(c.id)
				local orbit = type(c) == "table" and tonumber(c.orbit)
				local radius = orbit and orbit ~= 0 and radii[math.abs(orbit) + 1]
				if other and radius and radius > 0 then
					local r = orbit > 0 and radius or -radius
					local lo, hi = id, other
					if other < id then lo, hi, r = other, id, -r end
					curves[lo] = curves[lo] or {}
					curves[lo][hi] = r
				end
			end
		end
	end
	return curves
end

--- The loaded build's tree: every node it can show, with position and stats, and its allocation.
-- Remembers this allocation as the one "Reset" returns to.
function bridge.treeData()
	local spec = build.spec
	local tree = spec.tree
	local ascend, ascend2 = spec.curAscendClassName, spec.curSecondaryAscendClassName
	local okCurves, curves = pcall(linkCurves, spec)
	if not okCurves then curves = {} end
	local nodes = {}
	for id, node in pairs(spec.nodes) do
		if type(id) == "number" and nodeVisible(node, ascend, ascend2) then
			local links, bends = {}, nil
			for _, other in ipairs(node.linked or {}) do
				-- Each line once, and only between nodes that are shown.
				if other.id and other.id > id and nodeVisible(other, ascend, ascend2) then
					table.insert(links, other.id)
					local orbit = curves[id] and curves[id][other.id]
					if orbit then
						bends = bends or {}
						bends[tostring(other.id)] = orbit
					end
				end
			end
			-- A passive with options: its own name and every option's text, as if none were picked (specState
			-- has the pick, which edits can change).
			local own = node.isMultipleChoiceVariant and tree.nodes[id] or node
			local function lines(from)
				local out = {}
				for _, line in ipairs(from or {}) do
					if type(line) == "string" then table.insert(out, line) end
				end
				return out
			end
			local entry = {
				id = id,
				x = math.floor(node.x + 0.5),
				y = math.floor(node.y + 0.5),
				t = TREE_TYPES[node.type] or "n",
				n = own.dn,
				s = lines(own.sd),
				l = links,
			}
			if node.ascendancyName then entry.a = 1 end
			if node.isAttribute then entry.attr = 1 end
			if bends then entry.c = bends end
			-- The picture: the passive's icon, or a group emblem's pattern art.
			entry.ic = artPath(node.type == "OnlyImage" and node.activeEffectImage or own.icon)
			if node.isMultipleChoiceVariant then
				entry.opts = {}
				for _, option in ipairs(own.options or {}) do
					table.insert(entry.opts, { e = option.effectId, n = option.dn, s = lines(option.sd), ic = artPath(option.icon) })
				end
			end
			-- The group (for its plate and emblem), and arcs: nodes on the same orbit of a group are joined along the circle, as in game.
			if node.group and node.g then
				entry.g = node.g
				entry.gx = math.floor(node.group.x + 0.5)
				entry.gy = math.floor(node.group.y + 0.5)
			end
			if node.group and node.o and node.o > 0 and tree.orbitRadii then
				entry.o = node.o
				entry.r = tree.orbitRadii[node.o + 1]
			end
			-- The build's own start (PoE2 classes share starts, so "allocated" decides, not the class id).
			if node.type == "ClassStart" and (spec.allocNodes[id] or node.classStartIndex == spec.curClassId) then entry.start = 1 end
			table.insert(nodes, entry)
		end
	end
	local okUndo, state = pcall(function() return spec:CreateUndoState() end)
	treeBase = okUndo and state or nil
	treeBaseWeaponSet = activeWeaponSet()
	local out = specState()
	treeBaseOptions = out.options
	out.nodes = nodes
	return encode(out)
end

--- The current allocation and stats (after edits).
function bridge.treeSpec()
	return encode(specState())
end

local function recalc()
	build.buildFlag = true
	runCallback("OnFrame")
end

--- Allocation into weapon set I-III (1-3), or with normal points (0); always 0 without weapon sets.
local function allocModeFor(spec, mode)
	mode = math.floor(tonumber(mode) or 0)
	if not weaponSetsOn(spec) or mode < 0 or mode > 3 then return 0 end
	return mode
end

--- Runs fn with PoB's allocation mode set (PoB keeps it as its tree view's state), then puts it back.
local function withAllocMode(spec, mode, fn)
	if not weaponSetsOn(spec) then return fn() end
	local prev = spec.allocMode
	spec.allocMode = mode
	local ok, res = pcall(fn)
	spec.allocMode = prev
	if not ok then error(res, 0) end
	return res
end

--- The passives a click on this one allocates, in PoB's current allocation mode; nil when it can't.
-- PoE1's PoB has no weapon sets, so no such function: there it's always the shortest way.
local function allocationPath(spec, node)
	if not spec.GetEffectiveAllocationPath then return node.path end
	return spec:GetEffectiveAllocationPath(node)
end

--- PoB's IsConnectedToWeaponSetNodes: a keystone or jewel socket next to (or reached through)
-- weapon set passives can't take a normal point until those are removed.
local function touchesWeaponSet(node)
	for i = 2, #(node.path or {}) do
		local p = node.path[i]
		if p.alloc and (p.allocMode or 0) > 0 then return true end
	end
	for _, other in ipairs(node.linked or {}) do
		if other.alloc and (other.allocMode or 0) > 0 then return true end
	end
	return false
end

local SET_NAMES = { "I", "II", "III" }

--- Why a passive can't be allocated (or removed) this way, as PoB's tree says it; nil if it can.
local function blockedReason(spec, node, mode)
	if node.ascendancyName and mode > 0 and not node.alloc then
		return "Ascendancy passives always use normal points. Pick Main tree to allocate it."
	end
	local global = node.type == "Keystone" or node.type == "Socket" or node.containJewelSocket
	if not global then return nil end
	local kind = node.type == "Keystone" and "Keystones" or "Jewel sockets"
	if node.alloc then
		if mode > 0 and (node.allocMode or 0) == 0 then return kind .. " on your main tree can only be removed with Main tree picked." end
	elseif mode > 0 then
		return kind .. " always use normal points. Pick Main tree to allocate it."
	elseif node.path and touchesWeaponSet(node) then
		return kind .. " can't be allocated through weapon set passives. Remove those on the way first."
	end
	return nil
end

--- Allocates a node (with the path to it) or deallocates it (with what depends on it), the way
-- clicking it in PoB's tree does. mode (PoE2): 0 normal points, 1-3 into weapon set I-III, with
-- PoB's rules: a set's passives connect through normal ones and its own set's, never the other
-- set's; keystones, jewel sockets and ascendancy passives always take normal points.
function bridge.treeToggle(nodeId, mode)
	local spec = build.spec
	local node = spec.nodes[tonumber(nodeId)]
	if not node then return encode({ ok = false, error = "That passive isn't on this tree." }) end
	if node.type == "ClassStart" or node.type == "AscendClassStart" then
		return encode({ ok = false, error = "The starting point can't be changed here." })
	end
	mode = allocModeFor(spec, mode)
	local ok, err = pcall(function()
		local why = blockedReason(spec, node, mode)
		if why then error(why, 0) end
		if node.alloc then
			spec:DeallocNode(node)
		elseif node.type == "Mastery" then
			error("Mastery effects are picked in Path of Building.", 0)
		elseif not node.path then
			error("That passive can't be reached from your tree.", 0)
		else
			withAllocMode(spec, mode, function()
				local path = allocationPath(spec, node)
				if not path then
					error("Weapon set " .. (SET_NAMES[mode] or "") .. " can't reach that passive: the way there can't cross the other set's passives, keystones or jewel sockets.", 0)
				end
				-- PoB keeps an option that's already picked (and picks the first one otherwise).
				for _, p in ipairs(path) do
					if p.isMultipleChoiceVariant and not p.alloc and spec.SwitchVariantNode then spec:SwitchVariantNode(p.id, defaultOption(spec, p)) end
				end
				spec:AllocNode(node)
			end)
		end
	end)
	if not ok then return encode({ ok = false, error = tostring(err) }) end
	recalc()
	return encode(specState())
end

--- Which weapon set the numbers are for: 1-3, or 0 for the one the build was loaded with.
-- PoB counts a set's weapons and its weapon set passives only while that set is in use.
function bridge.treeWeaponSet(set)
	local items = build.itemsTab
	if not weaponSetsOn(build.spec) or not items or not items.activeItemSet then return encode(specState()) end
	set = math.floor(tonumber(set) or 0)
	if set < 1 or set > 3 then set = treeBaseWeaponSet or 1 end
	if items.activeItemSet.weaponSet ~= set then
		items.activeItemSet.weaponSet = set
		recalc()
	end
	return encode(specState())
end

--- Gives nodes a weapon set for a what-if (their stats then count only with that set, as once
-- allocated); returns how to put them back.
local function tagNodes(nodes, modeOf)
	local undo = {}
	for node in pairs(nodes) do
		local m = modeOf(node)
		if m and (node.allocMode or 0) ~= m then
			undo[node] = node.allocMode
			node.allocMode = m
		end
	end
	return function()
		for node, m in pairs(undo) do node.allocMode = m end
	end
end

--- Back to the allocation the build was loaded with.
function bridge.treeReset()
	if treeBase then
		local spec = build.spec
		-- PoB goes on editing the state's own list of picks (attributes, options): give it a copy, or the
		-- next reset would miss the ones taken off meanwhile.
		local state = {}
		for k, v in pairs(treeBase) do state[k] = v end
		if type(state.hashOverrides) == "table" then
			state.hashOverrides = {}
			for id, over in pairs(treeBase.hashOverrides) do state.hashOverrides[id] = over end
		end
		pcall(function() spec:RestoreUndoState(state) end)
		pcall(function() spec:BuildAllDependsAndPaths() end)
		recalc()
	end
	return encode(specState())
end

--- What (de)allocating a node would do, like PoB's tooltip: the node alone and with its path.
-- mode (PoE2): allocating with normal points (0) or into weapon set I-III (1-3).
function bridge.treeHover(nodeId, mode)
	local spec = build.spec
	local node = spec.nodes[tonumber(nodeId)]
	if not node or node.type == "ClassStart" or node.type == "AscendClassStart" then return encode({ ok = false }) end
	mode = allocModeFor(spec, mode)
	local ok, res = pcall(function()
		local calcFunc, calcBase = build.calcsTab:GetMiscCalculator(build)
		local blocked = blockedReason(spec, node, mode)
		local path
		if node.alloc then path = node.depends or {}
		elseif blocked or not node.path or node.type == "Mastery" then path = node.path or {}
		else
			-- The way a click with this mode would take (PoB: a weapon set's own graph).
			path = withAllocMode(spec, mode, function() return allocationPath(spec, node) end)
			if not path then
				blocked = "Weapon set " .. (SET_NAMES[mode] or "") .. " can't reach it: the way there can't cross the other set's passives, keystones or jewel sockets."
				path = {}
			end
		end
		local pathNodes = {}
		for _, p in pairs(path) do pathNodes[p] = true end
		local nodeOut, pathOut
		if node.alloc then
			nodeOut = calcFunc({ removeNodes = { [node] = true } })
			if #path > 1 then pathOut = calcFunc({ removeNodes = pathNodes }) end
		elseif node.type ~= "Mastery" and not blocked then
			-- Passives added into a weapon set only count while that set is in use, as once allocated.
			-- One with options counts with the option a click would pick.
			local one = withOption(spec, node, defaultOption(spec, node))
			local tagged, way = { [one] = true }, {}
			for p in pairs(pathNodes) do
				local n = p == node and one or (p.alloc and p) or withOption(spec, p, defaultOption(spec, p))
				tagged[n], way[n] = true, true
			end
			local restore = tagNodes(tagged, function(n)
				if n.alloc or mode == 0 then return nil end
				return isGlobalNode(n) and 0 or mode
			end)
			local okCalc, err = pcall(function()
				nodeOut = calcFunc({ addNodes = { [one] = true } })
				if #path > 1 then pathOut = calcFunc({ addNodes = way }) end
			end)
			restore()
			if not okCalc then error(err, 0) end
		end
		return {
			ok = true,
			alloc = node.alloc and true or false,
			-- Which set an allocated passive is in (PoE2): 0 normal, 1-3 weapon set I-III.
			allocMode = (node.alloc and weaponSetsOn(spec)) and (node.allocMode or 0) or nil,
			blocked = blocked,
			-- The option allocating it picks, when it offers several.
			option = not node.alloc and node.isMultipleChoiceVariant and defaultOption(spec, node) or nil,
			reachable = (node.alloc or (node.path and not blocked)) and true or false,
			pathLength = #path,
			-- Which passives: the path to it, or what comes off with it (PoB's own, for the tree's preview).
			pathIds = (function()
				local ids = {}
				for _, p in pairs(path) do if p.id and p ~= node then table.insert(ids, p.id) end end
				return ids
			end)(),
			base = pick(calcBase),
			node = nodeOut and pick(nodeOut) or nil,
			path = pathOut and pick(pathOut) or nil,
		}
	end)
	return encode(ok and res or { ok = false, error = tostring(res) })
end

--- Stats if the build had exactly these passives (e.g. the guide's tree on your character).
-- Nodes this tree doesn't have, and other classes' ascendancies, are skipped. sets (PoE2): node
-- id -> weapon set 1-3 for the other tree's weapon set passives; each passive counts the way the
-- other tree has it (in a set, or as a normal point), whatever this build has it as. options
-- (PoE2): node id -> effect id, the options the other tree picked.
function bridge.treeWhatIf(ids, sets, options)
	options = type(options) == "table" and options or {}
	local spec = build.spec
	local want = {}
	for _, id in ipairs(ids or {}) do
		local node = spec.nodes[tonumber(id)]
		if node and nodeVisible(node, spec.curAscendClassName, spec.curSecondaryAscendClassName) then
			want[node.id] = withOption(spec, node, options[tostring(node.id)])
		end
	end
	local ok, res = pcall(function()
		local add, remove = {}, {}
		for id, node in pairs(want) do
			if not spec.allocNodes[id] and node.type ~= "Mastery" then add[node] = true end
		end
		for id, node in pairs(spec.allocNodes) do
			if type(id) == "number" and not want[id] and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then remove[node] = true end
			-- Both trees have it, with different options.
			if want[id] and want[id] ~= node then add[want[id]], remove[node] = true, true end
		end
		local calcFunc, calcBase = build.calcsTab:GetMiscCalculator(build)
		local restore = function() end
		if weaponSetsOn(spec) then
			local tagged = {}
			for _, node in pairs(want) do tagged[node] = true end
			restore = tagNodes(tagged, function(n)
				if isGlobalNode(n) then return 0 end
				return math.floor(tonumber(type(sets) == "table" and sets[tostring(n.id)]) or 0)
			end)
		end
		local okCalc, out = pcall(function() return calcFunc({ addNodes = add, removeNodes = remove }) end)
		restore()
		if not okCalc then error(out, 0) end
		return { ok = true, base = pick(calcBase), stats = pick(out) }
	end)
	return encode(ok and res or { ok = false, error = tostring(res) })
end

--- treeWhatIf with the passives as JSON: an array of ids, or { ids = [...], sets = { [id] = set },
-- options = { [id] = effect id } } (any length fits in one argument).
function bridge.treeWhatIfJson(text)
	local arg = json.decode(tostring(text or "[]"))
	if type(arg) ~= "table" then return bridge.treeWhatIf({}) end
	if arg.ids ~= nil then return bridge.treeWhatIf(type(arg.ids) == "table" and arg.ids or {}, arg.sets, arg.options) end
	return bridge.treeWhatIf(arg)
end

-- ---- Guide gap report (docs/spec-guide-gap.md): what one build has that another hasn't ----

--- An item's text as PoB would save it (falls back to the text it was read from).
local function itemRaw(item)
	local ok, raw = pcall(function() return item:BuildRaw() end)
	if ok and type(raw) == "string" then return raw end
	return item.raw
end

--- PoB's config options by name (Modules/ConfigOptions, which ConfigTab already loaded).
local configOptions
local function configOption(var)
	if not configOptions then
		configOptions = {}
		local ok, list = pcall(require, "Modules.ConfigOptions")
		for _, opt in ipairs(ok and type(list) == "table" and list or {}) do
			if type(opt) == "table" and opt.var then configOptions[opt.var] = opt end
		end
	end
	return configOptions[var]
end

local function plainText(s)
	if type(s) ~= "string" then return nil end
	return (s:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", ""))
end

--- How PoB's Configuration tab names an option and a value of it: { label, type, value }.
local function configMeta(var, value)
	local opt = configOption(var)
	if not opt then return nil end
	local valueLabel
	if opt.type == "list" and type(opt.list) == "table" then
		for _, entry in ipairs(opt.list) do
			if entry.val == value then valueLabel = plainText(entry.label) end
		end
	end
	return { label = plainText(opt.label), type = opt.type, value = valueLabel }
end

local function isSupport(gem)
	local ok, v = pcall(function() return gem.gemData.grantedEffect.support end)
	return ok and v == true
end

--- What the loaded build is made of, for comparing it with another: worn items with their text,
-- skill groups and their gems, allocated passives (with their weapon set in PoE2), the active
-- config's options, and the main numbers.
function bridge.gapSnapshot()
	local s = build.spec
	local out = {
		ok = true, items = {}, groups = {}, nodes = {}, config = {},
		className = s and s.curClassName, ascendancy = realAscendancy(s and s.curAscendClassName),
		level = build.characterLevel, treeVersion = s and s.treeVersion,
		mainSkill = mainSkillName(), mainGroup = build.mainSocketGroup,
		weaponSet = activeWeaponSet(), stats = pick(build.calcsTab.mainOutput),
	}
	local itemsTab = build.itemsTab
	for name, slot in pairs(itemsTab.slots) do
		local it = itemsTab.items[slot.selItemId]
		if it then
			table.insert(out.items, {
				slot = name, nodeId = slot.nodeId, weaponSet = slot.weaponSet, inactive = slot.inactive or nil,
				fromList = (it.rarity == "UNIQUE" and it.title and filledUniques[it.title:lower()]) or nil,
				name = it.name, rarity = it.rarity, base = it.baseName or (it.base and it.base.name) or nil,
				raw = itemRaw(it),
			})
		end
	end
	for gi, g in ipairs(build.skillsTab.socketGroupList or {}) do
		local gems = {}
		for _, gem in ipairs(g.gemList or {}) do
			table.insert(gems, {
				name = gem.gemData and gem.gemData.name or gem.nameSpec, nameSpec = gem.nameSpec,
				effectId = (gem.grantedEffect and gem.grantedEffect.id) or (gem.gemData and gem.gemData.grantedEffectId) or nil,
				gemId = gem.gemId, skillId = gem.skillId, level = gem.level, quality = gem.quality,
				qualityId = gem.qualityId, enabled = gem.enabled ~= false, support = isSupport(gem),
			})
		end
		local actives = {}
		for _, sk in ipairs(g.displaySkillList or {}) do
			local ge = sk.activeEffect and sk.activeEffect.grantedEffect
			if ge and type(ge.name) == "string" then table.insert(actives, ge.name) end
		end
		table.insert(out.groups, {
			index = gi, label = g.label, slot = g.slot, enabled = g.enabled ~= false,
			fromItem = g.source ~= nil or nil, actives = actives, gems = gems,
		})
	end
	if s then
		local okOpt, options = pcall(pickedOptions, s)
		options = okOpt and options or {}
		for id, node in pairs(s.allocNodes) do
			if type(id) == "number" and nodeVisible(node, s.curAscendClassName, s.curSecondaryAscendClassName)
				and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then
				local mode = tonumber(node.allocMode) or 0
				table.insert(out.nodes, { id = id, set = mode > 0 and mode or nil, option = options[tostring(id)] })
			end
		end
		table.sort(out.nodes, function(a, b) return a.id < b.id end)
	end
	local cfg = build.configTab
	local cs = cfg.configSets and cfg.configSets[cfg.activeConfigSetId]
	for k, v in pairs((cs and cs.input) or cfg.input or {}) do
		local t = type(v)
		if t == "boolean" or t == "string" or (t == "number" and finite(v)) then out.config[k] = v end
	end
	out.configMeta = {}
	for k, v in pairs(out.config) do out.configMeta[k] = configMeta(k, v) end
	return encode(out)
end

local HEAD_TYPES = { Notable = true, Keystone = true, Socket = true }

--- Groups the passives another build has (want: node ids) that this build hasn't: each notable,
-- keystone or jewel socket with the missing passives on the shortest way to it from this build's
-- tree, through the other build's passives. Ascendancy passives the same way, on their own tree.
-- rest: missing passives on no group's way; masteries: missing mastery passives (their effect is
-- picked in PoB, so they aren't calculated); extra: passives this build has and the other hasn't.
function bridge.gapNodeGroups(text)
	local spec = build.spec
	local ids = json.decode(tostring(text or "[]"))
	if type(ids) ~= "table" then ids = {} end
	local wanted, missing = {}, {}
	for _, raw in ipairs(ids) do
		local node = spec.nodes[tonumber(raw)]
		if node and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then
			wanted[node.id] = node
			if not spec.allocNodes[node.id] then missing[node.id] = node end
		end
	end
	local function isHead(node)
		return HEAD_TYPES[node.type] or node.containJewelSocket or (node.ascendancyName and node.isNotable) or false
	end
	-- Shortest way from a head back to this build's tree, only through the other build's passives.
	local function wayIn(head)
		local prev, queue, i = { [head.id] = head }, { head }, 1
		while queue[i] do
			local node = queue[i]
			i = i + 1
			if spec.allocNodes[node.id] and node ~= head then
				local way, n = {}, prev[node.id]
				while n do
					if missing[n.id] then table.insert(way, n.id) end
					if n == head then break end
					n = prev[n.id]
				end
				return way, true
			end
			for _, other in ipairs(node.linked or {}) do
				if not prev[other.id] and (wanted[other.id] or spec.allocNodes[other.id]) then
					prev[other.id] = node
					table.insert(queue, other)
				end
			end
		end
		return { head.id }, false
	end
	local groups, onWay, masteries = {}, {}, {}
	for id, node in pairs(missing) do
		if node.type == "Mastery" then
			table.insert(masteries, { id = id, name = node.dn })
		elseif isHead(node) then
			local way, reached = wayIn(node)
			table.insert(groups, {
				head = id, name = node.dn, type = TREE_TYPES[node.type] or node.type,
				ascendancy = node.ascendancyName, nodes = way, reached = reached,
			})
		end
	end
	table.sort(groups, function(a, b)
		if #a.nodes ~= #b.nodes then return #a.nodes < #b.nodes end
		return a.head < b.head
	end)
	for _, g in ipairs(groups) do
		for _, id in ipairs(g.nodes) do onWay[id] = true end
	end
	local rest = {}
	for id, node in pairs(missing) do
		if not onWay[id] and node.type ~= "Mastery"
			and nodeVisible(node, spec.curAscendClassName, spec.curSecondaryAscendClassName) then
			table.insert(rest, id)
		end
	end
	table.sort(rest)
	local extra = {}
	for id, node in pairs(spec.allocNodes) do
		if type(id) == "number" and not wanted[id] and node.type ~= "ClassStart" and node.type ~= "AscendClassStart"
			and nodeVisible(node, spec.curAscendClassName, spec.curSecondaryAscendClassName) then
			table.insert(extra, id)
		end
	end
	table.sort(extra)
	local points = treePoints(spec)
	return encode({ ok = true, groups = groups, rest = rest, masteries = masteries, extra = extra, points = points })
end

--- A gem for a skill group, from a gapSnapshot gem (gemId first: it names the same gem in every
-- build of this PoB version).
local function newGem(g)
	return {
		nameSpec = g.nameSpec or g.name or "", gemId = g.gemId, skillId = g.skillId,
		level = tonumber(g.level) or 20, quality = tonumber(g.quality) or 0, qualityId = g.qualityId or "Default",
		enabled = g.enabled ~= false, enableGlobal1 = true, enableGlobal2 = true, count = 1,
	}
end

--- Changes skill groups in place (undone by the caller). Each op works on the list as the ops
-- before it left it:
--   { op = "set", group, gem, level?, quality?, qualityId? }   a gem's level or quality
--   { op = "add", group, gem = {…} }                           a gem added to a group
--   { op = "remove", group, gem }                              a gem taken out
--   { op = "replaceGroup", group, gems = {…} }                 a group's gems swapped for others
--   { op = "addGroup", label?, gems = {…} }                    a new group (an aura, a curse…)
-- Returns the names of gems PoB didn't recognise.
local function applyGemOps(ops)
	local list = build.skillsTab.socketGroupList
	local touched, unknown = {}, {}
	for _, op in ipairs(ops) do
		local g = op.group and list[tonumber(op.group)]
		if op.op == "addGroup" then
			g = { label = op.label or "", enabled = true, gemList = {} }
			for _, gem in ipairs(op.gems or {}) do table.insert(g.gemList, newGem(gem)) end
			table.insert(list, g)
		elseif not g then
			error("No skill group " .. tostring(op.group), 0)
		elseif op.op == "set" then
			local gem = g.gemList[tonumber(op.gem)]
			if not gem then error("No gem " .. tostring(op.gem) .. " in group " .. tostring(op.group), 0) end
			if op.level then gem.level = tonumber(op.level) end
			if op.quality then gem.quality = tonumber(op.quality) end
			if op.qualityId then gem.qualityId = op.qualityId end
		elseif op.op == "add" then
			table.insert(g.gemList, newGem(op.gem or {}))
		elseif op.op == "remove" then
			table.remove(g.gemList, tonumber(op.gem))
		elseif op.op == "replaceGroup" then
			g.gemList = {}
			for _, gem in ipairs(op.gems or {}) do table.insert(g.gemList, newGem(gem)) end
		else
			error("Unknown gem op " .. tostring(op.op), 0)
		end
		touched[g] = true
	end
	for g in pairs(touched) do
		build.skillsTab:ProcessSocketGroup(g)
		for _, gem in ipairs(g.gemList) do
			if gem.errMsg then table.insert(unknown, gem.nameSpec) end
		end
	end
	return unknown
end

--- Changes the active config's options in place (undone by the caller):
--   { replace = {…} }  every option as given (another build's config)
--   { set = {…}, unset = { keys } }  just these options
local function applyConfig(c)
	local cfg = build.configTab
	local input = cfg.configSets[cfg.activeConfigSetId].input
	if type(c.replace) == "table" then
		for k in pairs(input) do input[k] = nil end
		for k, v in pairs(c.replace) do input[k] = v end
	end
	for k, v in pairs(type(c.set) == "table" and c.set or {}) do input[k] = v end
	for _, k in ipairs(type(c.unset) == "table" and c.unset or {}) do input[k] = nil end
	cfg:BuildModList()
end

--- One what-if: gem and config changes (made, calculated, undone) and/or an item in a slot and
-- passives added (PoB's misc calculator, which changes nothing). The build is as before after.
local function runScenario(sc)
	local skUndo, cfgUndo
	local ok, res = pcall(function()
		local unknown
		if type(sc.gems) == "table" then
			skUndo = build.skillsTab:CreateUndoState()
			unknown = applyGemOps(sc.gems)
		end
		if type(sc.config) == "table" then
			cfgUndo = build.configTab:CreateUndoState()
			applyConfig(sc.config)
		end
		if skUndo or cfgUndo then recalc() end
		if not sc.item and not sc.nodes then
			return { ok = true, stats = pick(build.calcsTab.mainOutput), unknownGems = unknown }
		end
		local override, restoreSets = {}, function() end
		if sc.item then
			local okItem, item = parseItem(tostring(sc.item.raw or ""))
			if not okItem or not item or not item.base then error("Path of Building couldn't read the item for " .. tostring(sc.item.slot), 0) end
			if not build.itemsTab.slots[sc.item.slot] then error("This build has no slot " .. tostring(sc.item.slot), 0) end
			override.repSlotName, override.repItem = sc.item.slot, item
		end
		if type(sc.nodes) == "table" then
			local spec = build.spec
			local add = {}
			local options = type(sc.nodes.options) == "table" and sc.nodes.options or {}
			for _, raw in ipairs(sc.nodes.ids or {}) do
				local node = spec.nodes[tonumber(raw)]
				if node and not spec.allocNodes[node.id] and node.type ~= "Mastery"
					and nodeVisible(node, spec.curAscendClassName, spec.curSecondaryAscendClassName) then
					add[withOption(spec, node, options[tostring(node.id)])] = true
				end
			end
			override.addNodes = add
			local remove = {}
			for _, raw in ipairs(sc.nodes.remove or {}) do
				local node = spec.nodes[tonumber(raw)]
				if node and spec.allocNodes[node.id] then remove[node] = true end
			end
			if next(remove) then override.removeNodes = remove end
			if weaponSetsOn(spec) and type(sc.nodes.sets) == "table" then
				local sets = sc.nodes.sets
				restoreSets = tagNodes(add, function(n)
					if isGlobalNode(n) then return 0 end
					return math.floor(tonumber(sets[tostring(n.id)]) or 0)
				end)
			end
		end
		local calcFunc = build.calcsTab:GetMiscCalculator(build)
		local okBase, base = pcall(calcFunc, {}, true)
		local okCalc, out = pcall(calcFunc, override, true)
		restoreSets()
		if not okCalc then error(out, 0) end
		return { ok = true, base = okBase and pick(base) or nil, stats = pick(out), unknownGems = unknown }
	end)
	if skUndo then pcall(function() build.skillsTab:RestoreUndoState(skUndo) end) end
	if cfgUndo then pcall(function() build.configTab:RestoreUndoState(cfgUndo) build.configTab:BuildModList() end) end
	if skUndo or cfgUndo then recalc() end
	if not ok then return { ok = false, error = tostring(res) } end
	return res
end

--- Many what-ifs in one call: a JSON array of { id, item = { slot, raw }, nodes = { ids, sets, options },
-- gems = { ops }, config = { … } }. Returns { ok, results = { [i] = { id, ok, stats, base?,
-- unknownGems?, error? } } } in the same order.
function bridge.whatIfBatch(text)
	local list = json.decode(tostring(text or "[]"))
	if type(list) ~= "table" then return encode({ ok = false, error = "Not a list of what-ifs." }) end
	local results = {}
	for i, sc in ipairs(list) do
		local r = type(sc) == "table" and runScenario(sc) or { ok = false, error = "Not a what-if." }
		r.id = type(sc) == "table" and sc.id or nil
		results[i] = r
	end
	return encode({ ok = true, results = results })
end

-- ---- Patch impact report (docs/spec-patch-impact.md): one definition from an older PoB version ----

--- PoB's own processMod (private to Modules/Data.lua): an upvalue of the stat map metatable it installs.
local function pobProcessMod()
	local idx = data.skillStatMapMeta and data.skillStatMapMeta.__index
	for i = 1, 80 do
		local name, val = getupvalue(idx, i)
		if not name then break end
		if name == "processMod" then return val end
	end
	error("Path of Building's skill data loader has changed (processMod not found).", 0)
end

--- The helpers PoB passes to every skill file (Modules/Data.lua; the same in every version).
local function makeSkillMod(modName, modType, modVal, flags, keywordFlags, ...)
	return { name = modName, type = modType, value = modVal, flags = flags or 0, keywordFlags = keywordFlags or 0, ... }
end
local function makeFlagMod(modName, ...) return makeSkillMod(modName, "FLAG", true, 0, 0, ...) end
local function makeSkillDataMod(k, v, ...) return makeSkillMod("SkillData", "LIST", { key = k, value = v }, 0, 0, ...) end

--- A data file of another PoB version, run into a scratch table (each file once per call).
local function oldDataFile(cache, path, fill)
	if cache[path] == nil then
		local f = io.open(path, "rb")
		if not f then error("Can't read " .. path, 0) end
		local text = f:read("*a")
		f:close()
		local chunk, err = loadstring(text, "=" .. path)
		if not chunk then error(err, 0) end
		local t = {}
		fill(chunk(), t)
		cache[path] = t
	end
	return cache[path]
end

--- PoB's post-processing for one skill definition (Modules/Data.lua's loop, PoE1 and PoE2).
local function setupSkill(ge, id, processMod)
	local n, ctx = ge.name:match("^(.-)%s*%(<<support_context_(%a+)>>%)$")
	if n then ge.name, ge.supportContext = n, ctx end
	if sanitiseText then ge.name = sanitiseText(ge.name) end
	ge.id = id
	ge.modSource = "Skill:" .. id
	local poe2 = ge.statSets ~= nil
	local parts = poe2 and tableConcat({ ge }, ge.statSets) or { ge }
	for _, part in pairs(parts) do
		for _, list in pairs({ part.baseMods, part.qualityMods, part.levelMods }) do
			for _, mod in pairs(list) do
				if mod.name then processMod(ge, mod) else for _, m in ipairs(mod) do processMod(ge, m) end end
			end
		end
	end
	for _, set in pairs(parts) do
		set.statMap = set.statMap or {}
		setmetatable(set.statMap, data.skillStatMapMeta)
		set.statMap._grantedEffect = ge
		for name, map in pairs(set.statMap) do
			if name ~= "_grantedEffect" and type(map) == "table" then
				for _, mg in ipairs(map) do
					if mg.name then processMod(ge, mg, name) else for _, m in ipairs(mg) do processMod(ge, m, name) end end
				end
			end
		end
	end
	return ge
end

local function reprocessSkills()
	for _, g in ipairs(build.skillsTab.socketGroupList or {}) do build.skillsTab:ProcessSocketGroup(g) end
end

--- The items in the build whose text matches test(item); replaces them with parse(item), returns how
-- to put them back.
local function swapItems(test, parse)
	local items, undo = build.itemsTab.items, {}
	for _, slot in pairs(build.itemsTab.slots) do
		local it = items[slot.selItemId]
		if it and not undo[slot.selItemId] and test(it) then
			local ok, fresh = parseItem(parse(it))
			if ok and fresh and fresh.base then
				fresh.id = it.id
				undo[slot.selItemId] = it
				items[slot.selItemId] = fresh
			end
		end
	end
	return function() for id, it in pairs(undo) do items[id] = it end end, next(undo) ~= nil
end

--- Puts one older definition back and returns how to undo it:
--   { kind = "skill", skillId, file }         a skill from that version's data file
--   { kind = "base", name, key, file }    an item base, and the build's items on it read again
--   { kind = "unique", name, text }      a unique from PoB's list (only uniques the load filled in)
--   { kind = "node", node, sd = { lines } }
--   { kind = "misc", file }             the game's numbers from that version's Data/Misc.lua a passive's stat lines
local function putBackOne(p, cache)
	if p.kind == "skill" then
		local old = oldDataFile(cache, p.file, function(fn, t) fn(t, makeSkillMod, makeFlagMod, makeSkillDataMod) end)
		local def = old[p.skillId]
		if not def then error("Not in the older data: " .. tostring(p.skillId), 0) end
		-- A fresh copy each time: setup changes the table.
		local ge = setupSkill(copyTable(def), p.skillId, pobProcessMod())
		local prev = data.skills[p.skillId]
		data.skills[p.skillId] = ge
		local gems = {}
		for _, gem in pairs(data.gems) do
			if gem.grantedEffect == prev then gems[#gems + 1] = gem; gem.grantedEffect = ge; if gem.grantedEffectList then gem.grantedEffectList[1] = ge end end
		end
		if prev then data.gemForSkill[ge] = data.gemForSkill[prev] end
		reprocessSkills()
		return function()
			data.skills[p.skillId] = prev
			for _, gem in ipairs(gems) do gem.grantedEffect = prev; if gem.grantedEffectList then gem.grantedEffectList[1] = prev end end
			reprocessSkills()
		end
	elseif p.kind == "base" then
		local old = oldDataFile(cache, p.file, function(fn, t) fn(t) end)
		local def = old[p.key]
		if not def then error("Not in the older data: " .. tostring(p.key), 0) end
		local base = copyTable(def)
		base.id = p.key
		base.implicitLines = {}
		for line in (base.implicit or ""):gmatch("[^\n]+") do table.insert(base.implicitLines, line) end
		local prevByKey, prevByName = data.itemBases[p.key], data.itemBasesByName and data.itemBasesByName[p.name]
		data.itemBases[p.key] = base
		if data.itemBasesByName then data.itemBasesByName[p.name] = { base } end
		local restoreItems = swapItems(function(it) return it.baseName == p.name or (it.base and it.base.name == p.name) end, function(it) return itemRaw(it) end)
		return function()
			restoreItems()
			data.itemBases[p.key] = prevByKey
			if data.itemBasesByName then data.itemBasesByName[p.name] = prevByName end
		end
	elseif p.kind == "unique" then
		local want = tostring(p.name):lower()
		if not filledUniques[want] then return function() end end
		local text = tostring(p.text or "")
		local raw = text:match("^%s*Rarity:") and text or ("Rarity: UNIQUE\n" .. text)
		return (swapItems(function(it) return it.rarity == "UNIQUE" and it.title and it.title:lower() == want end, function(it) return raw:gsub("%s+$", "") .. (filledExtras[it.id] or "") end))
	elseif p.kind == "misc" then
		-- The game's numbers in Data/Misc.lua (life per level, monster tables, constants): that file
		-- returns a table PoB copies into data at load.
		local old = oldDataFile(cache, p.file, function(t, out) for k, v in pairs(t) do out[k] = v end end)
		local prev = {}
		for k, v in pairs(old) do prev[k] = data[k]; data[k] = v end
		return function() for k in pairs(old) do data[k] = prev[k] end end
	elseif p.kind == "node" then
		local tree = build.spec.tree
		local node = tree.nodes[tonumber(p.node)]
		if not node then error("No passive " .. tostring(p.node), 0) end
		local prev = node.sd
		node.sd = p.sd or {}
		tree:ProcessStats(node)
		return function()
			node.sd = prev
			tree:ProcessStats(node)
		end
	end
	error("Unknown kind " .. tostring(p.kind), 0)
end

--- Each older definition put back on its own: a JSON array of { id, ...putBackOne fields }. Returns
-- the numbers with it ({ id, ok, stats, error? }) in the same order; the build is as before after.
function bridge.putBack(text)
	local list = json.decode(tostring(text or "[]"))
	if type(list) ~= "table" then return encode({ ok = false, error = "Not a list." }) end
	local cache, results = {}, {}
	for i, p in ipairs(list) do
		local undo
		local ok, err = pcall(function()
			undo = putBackOne(p, cache)
			recalc()
		end)
		results[i] = ok and { id = p.id, ok = true, stats = pick(build.calcsTab.mainOutput) } or { id = p.id, ok = false, error = tostring(err) }
		if undo then pcall(undo) end
		recalc()
	end
	return encode({ ok = true, results = results })
end

--- The stat lines of passives (for comparing two versions' trees): { [id] = { name, sd } }.
function bridge.nodeStats(text)
	local ids = json.decode(tostring(text or "[]"))
	local tree, out = build.spec.tree, {}
	for _, raw in ipairs(type(ids) == "table" and ids or {}) do
		local node = tree.nodes[tonumber(raw)]
		if node then out[tostring(node.id)] = { name = node.dn, sd = node.sd or {} } end
	end
	return encode({ ok = true, nodes = out })
end

-- ---- Skill gem cards: what PoB's own gem tooltip says, as data ----

local gemIndex

--- PoB's gem for a build's gem. The skill it grants comes first: it tells a transfigured gem from
-- its base gem (a build saves the same gemId for both). Then the gem id, then the name.
local function findGem(g)
	if not gemIndex then
		gemIndex = {}
		for id, gem in pairs(data.gems) do
			local skill = gem.grantedEffectId
			if skill then
				gemIndex[skill] = gemIndex[skill] or {}
				table.insert(gemIndex[skill], { id = tostring(id), gem = gem })
			end
		end
		for _, list in pairs(gemIndex) do table.sort(list, function(a, b) return a.id < b.id end) end
	end
	local list = g.skillId and gemIndex[g.skillId]
	if list then
		for _, e in ipairs(list) do
			if e.gem.name == g.name then return e.gem end
		end
		return list[1].gem
	end
	if g.gemId and data.gems[g.gemId] then return data.gems[g.gemId] end
	if type(g.name) == "string" and g.name:match("%S") then
		-- A gem that has tiers now ("Pierce" is "Pierce I" since) counts as its first.
		for _, gem in pairs(data.gems) do
			if gem.name == g.name .. " I" then return gem end
		end
		local ok, _, gem = pcall(function() return build.skillsTab:FindSkillGem(g.name) end)
		if ok then return gem end
	end
	return nil
end

local function plainText(s)
	return (s:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", ""):gsub("^%s+", ""):gsub("%s+$", ""))
end

--- Stands in for PoB's Tooltip while it writes a gem's, and sorts the lines by what they are:
-- sections (the gem, then each further part of the skill), each with props, description and stats.
local function gemRecorder()
	local card = { sections = { { props = {}, desc = {}, stats = {} } }, notes = {}, flavour = {} }
	local first = true
	local rec = { lines = {}, childTooltips = {} }
	local starts = function(text, code) return code ~= nil and text:sub(1, #code) == code end
	function rec:AddSeparator() end
	function rec:AddLine(size, text)
		if type(text) ~= "string" then return end
		text = text:gsub("^%s+", "")
		local plain = plainText(text)
		if plain == "" then return end
		local section = card.sections[#card.sections]
		if first then
			first = false
			card.name = plain
		elseif starts(text, colorCodes.WARNING) then
			table.insert(card.notes, plain)
		elseif starts(text, colorCodes.UNIQUE) then
			table.insert(card.flavour, plain)
		elseif starts(text, colorCodes.GEMDESCRIPTION) then
			table.insert(section.desc, plain)
		elseif starts(text, colorCodes.GEM) then
			-- Bigger: the name of a further part. PoE1 writes the description in the same colour.
			if size >= 20 then
				table.insert(card.sections, { title = plain, props = {}, desc = {}, stats = {} })
			else
				table.insert(section.desc, plain)
			end
		elseif starts(text, colorCodes.MAGIC) or starts(text, colorCodes.UNSUPPORTED) or starts(text, colorCodes.ENCHANTED) then
			table.insert(section.stats, plain)
		elseif plain:match("^Requires[: ]") then
			-- "Requires Level 90, 155 Int" and (PoE2) the weapons it needs.
			table.insert(section.props, { "Requires", (plain:gsub("^Requires:?%s*", "")) })
		else
			local label, value = plain:match("^([^:]+):%s*(.+)$")
			if label == "Tier" or (label == "Cast Time" and card.support) then
				return -- PoB's own lines: the game's tooltip doesn't have them
			elseif label then
				table.insert(section.props, { label, value })
			elseif plain ~= card.tags and plain ~= card.type then
				table.insert(section.props, { "", plain })
			end
		end
	end
	return rec, card
end

local function gemCard(g)
	local gem = findGem(g)
	if not gem or not gem.grantedEffect then return nil end
	local inst = newGem({ name = gem.name, gemId = gem.id, skillId = gem.grantedEffectId, level = g.level or 1, quality = g.quality })
	inst.gemData = gem
	calcLib.validateGemLevel(inst)
	local rec, card = gemRecorder()
	card.type = type(gem.gemType) == "string" and gem.gemType or nil
	card.tags = type(gem.tagString) == "string" and gem.tagString ~= "" and gem.tagString or nil
	card.support = gem.grantedEffect.support and true or false
	local control = setmetatable({ tooltip = rec, skillsTab = build.skillsTab }, { __index = common.classes.GemSelectControl })
	control:AddGemTooltip(inst)
	return card
end

--- Cards for a JSON list of gems { name, skillId?, gemId?, level?, quality? }, in the same order;
-- false for a gem this PoB doesn't know. noBuild: PoB has no build loaded (its tooltip needs one).
function bridge.gemCards(listJson)
	if not (build and build.skillsTab and build.calcsTab and build.calcsTab.mainEnv) then
		return encode({ ok = false, noBuild = true, error = "No build is loaded." })
	end
	local list = json.decode(listJson)
	if type(list) ~= "table" then return encode({ ok = false, error = "No gems given." }) end
	-- PoB's note on stats it doesn't calculate isn't part of the gem.
	local notes = main.notSupportedModTooltips
	main.notSupportedModTooltips = false
	local cards, failed = {}, nil
	for i, g in ipairs(list) do
		local ok, card = pcall(gemCard, g)
		if not ok then failed = failed or tostring(card) end
		cards[i] = ok and card or false
	end
	main.notSupportedModTooltips = notes
	return encode({ ok = true, cards = cards, failed = failed })
end

return encode({ ok = true, ready = true, version = launch and launch.versionNumber or nil })
