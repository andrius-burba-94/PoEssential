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

-- Sandbox. PoB only needs to read its own files to calculate; take away everything else
-- (security audit 2026-12-06): no commands, no native libraries, no network, no writing.
do
	local l_require = require
	local blocked = { ffi = true, ["jit.util"] = true }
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
	package.loadlib = nil
	package.preload.ffi = nil
	package.loaded.ffi = nil
	local deny = function() return nil, "disabled in PoEssential" end
	os.remove = deny
	os.rename = deny
	os.exit = function() error("os.exit is disabled in PoEssential") end
	local open = io.open
	io.open = function(path, mode)
		if mode and tostring(mode):find("[wa+]") then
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

local function pick(output)
	local out = {}
	if not output then return out end
	for _, k in ipairs(STAT_KEYS) do
		local v = output[k]
		if type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge then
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
	end
	return uniqueByTitle
end

local function xmlUnescape(s)
	return (s:gsub("&lt;", "<"):gsub("&gt;", ">"):gsub("&quot;", '"'):gsub("&apos;", "'"):gsub("&#39;", "'"):gsub("&amp;", "&"))
end
local function xmlEscape(s)
	return (s:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"))
end

local function fillUniques(xml)
	if not xml:find('poessentialUnique="1"', 1, true) then return xml end
	local byTitle = uniqueIndex()
	if not byTitle then return xml end
	return (xml:gsub('(<Item id="%d+") poessentialUnique="1">(.-)</Item>', function(head, body)
		local name = xmlUnescape(body):match("Rarity: UNIQUE%s*\n%s*([^\n]-)%s*\n")
		local it = name and byTitle[name:lower()]
		if not it then return head .. ">" .. body .. "</Item>" end
		-- Some PoB versions keep the rarity line in the unique list's text, some don't.
		local raw = it.raw:match("^%s*Rarity:") and it.raw or ("Rarity: UNIQUE\n" .. it.raw)
		return head .. ">\n" .. xmlEscape(raw) .. "\n</Item>"
	end))
end

--- Loads a build from PoB XML and returns its stats.
function bridge.load(xml)
	xml = fillUniques(xml)
	__mainObject__.main:SetMode("BUILD", false, "overlay", xml)
	runCallback("OnFrame")
	build = __mainObject__.main.modes["BUILD"]
	if not build or not build.calcsTab or not build.calcsTab.mainOutput then
		return encode({ ok = false, error = "The build didn't load." })
	end
	local s = build.spec
	return encode({
		ok = true,
		className = s and s.curClassName,
		ascendancy = s and s.curAscendClassName,
		level = build.characterLevel,
		mainSkill = mainSkillName(),
		stats = pick(build.calcsTab.mainOutput),
	})
end

--- What the loaded build has (for checks and troubleshooting): items, skills, passives.
function bridge.describe()
	local out = { items = {}, skills = {}, mainSkill = mainSkillName(), nodes = 0 }
	local s = build.spec
	out.className = s and s.curClassName
	out.ascendancy = s and s.curAscendClassName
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
	return encode({ ok = true, mainSkill = mainSkillName(), stats = pick(build.calcsTab.mainOutput) })
end

--- What equipping an item (pasted item text) would do, per slot it fits.
function bridge.compare(itemText)
	-- Two styles: newer PoB (PoE1 2.69, PoE2 0.24+) refuses constructor arguments, so create,
	-- then parse with :Item(raw), as its ItemsTab does. Older PoE2 PoB (0.23) parses in the
	-- constructor: new("Item", raw). The class says which: only the newer style has :Item.
	local cls = common and common.classes and common.classes.Item
	local methodStyle = cls ~= nil and type(rawget(cls, "Item")) == "function"
	local okItem, item = pcall(function()
		if methodStyle then return new("Item"):Item(itemText) end
		return new("Item", itemText)
	end)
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
	for slotName, slot in pairs(itemsTab.slots) do
		-- Slots like Ring 3 or Graft 1 only exist for some builds; PoB hides them with shown().
		local shown = true
		if type(slot.shown) == "function" then
			local okShown, v = pcall(slot.shown)
			shown = (not okShown) or (v and true or false)
		end
		local okSlot = shown and not slot.nodeId and not slot.inactive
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
				stats = pick(output),
				unmetRequirements = req,
			})
		end
	end
	return encode({ ok = true, item = item.name, mainSkill = mainSkillName(), base = pick(base), results = results })
end

return encode({ ok = true, ready = true, version = launch and launch.versionNumber or nil })
