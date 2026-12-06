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

bridge = {}

function bridge.ping()
	return encode({ ok = true, version = launch and launch.versionNumber or "?" })
end

--- Loads a build from PoB XML and returns its stats.
function bridge.load(xml)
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
		stats = pick(build.calcsTab.mainOutput),
	})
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
	return encode({ ok = true, stats = pick(build.calcsTab.mainOutput) })
end

--- What equipping an item (pasted item text) would do, per slot it fits.
function bridge.compare(itemText)
	-- PoB 2.69 classes don't take constructor arguments: create, then parse (as ItemsTab does).
	local okItem, item = pcall(function() return new("Item"):Item(itemText) end)
	if not okItem or not item then
		return encode({ ok = false, error = "Path of Building couldn't read this item: " .. tostring(item) })
	end
	if not item.base then
		return encode({ ok = false, error = "Path of Building doesn't know this item's base type." })
	end
	local itemsTab = build.itemsTab
	local calcFunc = build.calcsTab:GetMiscCalculator()
	local base = calcFunc({}, true)
	local useSecond = itemsTab.activeItemSet and itemsTab.activeItemSet.useSecondWeaponSet
	local results = {}
	for slotName, slot in pairs(itemsTab.slots) do
		-- Slots like Ring 3 or Graft 1 only exist for some builds; PoB hides them with shown().
		local shown = true
		if type(slot.shown) == "function" then
			local okShown, v = pcall(slot.shown)
			shown = (not okShown) or (v and true or false)
		end
		local okSlot = shown and not slot.nodeId and not slot.inactive
			and (not slot.weaponSet or slot.weaponSet == (useSecond and 2 or 1))
			and itemsTab:IsItemValidForSlot(item, slotName)
		if okSlot then
			local current = itemsTab.items[slot.selItemId]
			local output = calcFunc({ repSlotName = slotName, repItem = item }, true)
			local req = {}
			for _, a in ipairs({ "Str", "Dex", "Int" }) do
				local need, have = output["Req" .. a], output[a]
				if need and have and need > have then
					local src = output["Req" .. a .. "Item"]
					local from = src and (src.source == "Item" and src.sourceItem and src.sourceItem.name
						or src.source == "Gem" and src.sourceGem and src.sourceGem.nameSpec) or nil
					table.insert(req, { attr = a, need = need, have = have, from = from })
				end
			end
			table.insert(results, {
				slot = slotName,
				-- PoB names unnamed crafted items "New Item"; show the base type instead.
				replacing = current and ((current.name and not current.name:find("^New Item") and current.name)
					or current.baseName or (current.base and current.base.name) or current.name) or nil,
				stats = pick(output),
				unmetRequirements = req,
			})
		end
	end
	return encode({ ok = true, item = item.name, base = pick(base), results = results })
end

return encode({ ok = true, ready = true, version = launch and launch.versionNumber or nil })
