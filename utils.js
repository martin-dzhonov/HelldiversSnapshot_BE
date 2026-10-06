const {
    factions,
    missionNames,
    strategemsDict,
    weaponsDict,
    itemsDict,
    categories,
    getHistoryDict,
    getTotalsDict
} = require('./constants');


function getDateShort(isoString) {
    const date = new Date(isoString);
    return `${date.getUTCDate()}/${date.getUTCMonth() + 1}`
}

function groupByWeekRange(data) {
    const grouped = {};

    for (const dateStr in data) {
        const [day, month] = dateStr.split("/").map(Number);
        const date = new Date(2025, month - 1, day);

        const dayOfWeek = date.getDay() || 7;
        const weekStart = new Date(date);
        weekStart.setDate(date.getDate() - dayOfWeek + 1);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);

        const formatDate = d => String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0");
        const weekKey = `${formatDate(weekStart)}-${formatDate(weekEnd)}`;

        if (!grouped[weekKey]) grouped[weekKey] = 0;
        grouped[weekKey] += data[dateStr];
    }

    return Object.fromEntries(
        Object.entries(grouped)
            .sort(([a], [b]) => {
                const [aStart] = a.split("-");
                const [bStart] = b.split("-");
                const [ad, am] = aStart.split("/").map(Number);
                const [bd, bm] = bStart.split("/").map(Number);
                return new Date(2025, am - 1, ad) - new Date(2025, bm - 1, bd);
            })
    );
}

function parseMMDDYYYY(dateStr) {
    if (dateStr === "Present") return new Date();
    const [month, day, year] = dateStr.split("/").map(Number);
    return new Date(year, month - 1, day);
}

function formatRanges(data) {
    const result = {};
    const keys = Object.keys(data).map(Number).sort((a, b) => a - b);
    let previous = 0;
    for (let key of keys) {
        result[`${previous}-${key}`] = data[key];
        previous = key;
    }
    return result;
}

function trimKeys(obj) {
    const result = {}
    for (const [key, value] of Object.entries(obj)) {
        const newKey = key.length > 18 ? key.slice(0, 18) + '..' : key
        result[newKey] = value
    }
    return result
}
const getDistributions = (data) => {
    const result = {
        level: {},
        difficulty: {},
        mission: {},
        planet: {},
        dates: {}
    }

    data.forEach((game) => {
        let difficulty = game.difficulty > 6 ? game.difficulty : 7;
        let missionLen = getMissionLength(game.mission);
        let mission = game.mission;
        let planet = game.planet;
        let dateShort = getDateShort(game.createdAt);

        if (result.difficulty[difficulty]) {
            result.difficulty[difficulty]++
        } else {
            result.difficulty[difficulty] = 1;
        }

        if (result.mission[mission] && mission !== null) {
            result.mission[mission]++
        } else {
            result.mission[mission] = 1;
        }

        if (result.planet[planet] && planet !== null) {
            result.planet[planet]++
        } else {
            result.planet[planet] = 1;
        }

        if (result.dates[dateShort]) {
            result.dates[dateShort]++
        } else {
            result.dates[dateShort] = 1;
        }

        game.players.forEach((player) => {
            if (player) {
                if (player?.level) {
                    const lvlRounded = Math.min(300, Math.ceil(player.level / 30) * 30);
                    
                    if (result.level[lvlRounded]) {
                        result.level[lvlRounded]++
                    } else {
                        result.level[lvlRounded] = 1;
                    }
                }
            }
        })
    });

    const planetsFiltered = Object.fromEntries(
        Object.entries(result.planet).filter(([key, value]) => value > 15)
    );

    const missionsFiltered = Object.fromEntries(
        Object.entries(result.mission).filter(([key, value]) => value > 15)
    );

    result.planet = planetsFiltered;
    result.mission = trimKeys(missionsFiltered);
    result.dates = groupByWeekRange(result.dates)
    result.level = formatRanges(result.level)

    return result;
}

const getPercentage = (number1, number2, decimals = 1) => {
    if (number2 === 0) return 0;
    const raw = (number1 / number2) * 100;
    if (raw === 0) return 0;
    if (raw > 0.01 && raw < 0.1) return Number(raw.toFixed(2));
    return Number(raw.toFixed(decimals));
};

function buildFilter(patchPeriod, difficulty, mission) {
    return {
        ...(difficulty !== 0 && { difficulty }),
        ...(mission && { mission: { $in: getMissionsByLength(mission) } }),
        createdAt: {
            $gte: new Date(patchPeriod.start),
            $lte: patchPeriod.end.toLowerCase() === 'present' ?
                new Date() :
                new Date(patchPeriod.end),
        },
    };
}



function mergeItemData(itemPatchData, itemHistory, ranks) {
    const result = {};
    for (const faction of new Set([...Object.keys(itemHistory), ...Object.keys(itemPatchData)])) {
        result[faction] = {
            ...itemPatchData[faction],
            ...itemHistory[faction],
            ranks
        };
    }
    return result;
}

function extractKeyFromFactions(obj, targetKey) {
    const result = {};
    for (const faction in obj) {
        const factionData = obj[faction];
        const itemsData = factionData?.items;
        if (itemsData && itemsData[targetKey]) {
            result[faction] = itemsData[targetKey];
        }
    }

    return result;
}

const getHistoricalData = (data, dictNames) => {
    const result = getHistoryDict(dictNames);
    for (let i = 0; i < data.length; i++) {
        const patchData = data[i];
        for (const faction of factions) {
            const factionData = patchData[faction];
            const factionResult = result[faction];
            factionResult.totals.unshift(factionData.total);

            const itemsData = factionData.items;
            const itemsResult = factionResult.items;

            for (const [key, value] of Object.entries(itemsData)) {
                const item = itemsResult[key];
                const values = item.values;
                const isNew = values.length > 0 && values.every(item => item.loadouts < 0);
                item.values.unshift({
                    ...value.values,
                    ...(isNew && { isNew })
                });
            }
        }
    }

    return result;
};

const strategemCompanionsByCategory = (companions) => {
    const sorted = Object.entries(companions)
        .sort(([, a], [, b]) => b - a)
        .map((item) => { return { name: item[0], total: item[1] } })
        .filter((item) => item.name !== 'null')

    return {
        all: sorted.slice(0, 4),
        eagle: sorted.filter((item) => {
            return strategemsDict[item.name].category === "Eagle/Orbital";
        }).slice(0, 4),
        support: sorted.filter((item) => {
            return strategemsDict[item.name].category === "Support";
        }).slice(0, 4),
        defensive: sorted.filter((item) => {
            return strategemsDict[item.name].category === "Defensive"
        }).slice(0, 4)
    }
};

const weaponCompanionsByCategory = (companions) => {
    const sorted = Object.entries(companions)
        .sort(([, a], [, b]) => b - a)
        .map((item) => { return { name: item[0], total: item[1] } })
        .filter((item) => item.name !== 'null')

    return {
        primary: sorted.filter((item) => {
            return weaponsDict[item.name].category === "Primary";
        }).slice(0, 4),
        secondary: sorted.filter((item) => {
            return weaponsDict[item.name].category === "Secondary";
        }).slice(0, 4),
        throwable: sorted.filter((item) => {
            return weaponsDict[item.name].category === "Throwable"
        }).slice(0, 4)
    }
};

function parseMissionValues(itemData, patchData) {
    const missionsList = ['short', 'long'];
    factions.forEach(faction => {
        const itemDiffsData = itemData[faction].missions;
        const totalsData = patchData[faction].total.missions;
        missionsList.forEach(mission => {
            itemDiffsData[mission].value = getPercentage(itemDiffsData[mission].loadouts, totalsData[mission].loadouts);
        })
    })
}


function saveCategoryData(model, totals, patch, difficulty, mission, category) {
    const doc = totalsByCategory({
        ...totals,
        filter: { patch, difficulty, mission }
    }, category);
    return model.create(doc);
}

function parseDiffsValues(itemData, patchData) {
    const difficulties = [7, 8, 9, 10];
    factions.forEach(faction => {
        const itemDiffsData = itemData[faction].diffs;
        const totalsData = patchData[faction].total.diffs;
        difficulties.forEach(difficulty => {
            itemDiffsData[difficulty].value = getPercentage(itemDiffsData[difficulty].loadouts, totalsData[difficulty].loadouts);
        })
    })
}

function totalsByCategory(totals, category) {
    const result = { filter: totals.filter };

    for (const faction of factions) {
        if (totals[faction]) {
            const catData = totals[faction][category];
            const totalData = totals[faction].total?.[category];
            result[faction] = {
                total: totalData ? { ...totalData } : {},
                items: catData ? { ...catData } : {}
            };
        }
    }

    return result;
}
function computeFactionTotals2(mongoData) {
    const factionsShort = ['terminid'];
    const dataSegmented = factionsShort.map(f => mongoData.filter(game => game.faction === f));
    return factionsShort.reduce((acc, f, i) => {
        acc[f] = parseTotals2(dataSegmented[i]);
        return acc;
    }, {});
}

function parseTotals2(games, category, newItemsSet) {
    const totals = { games: 0, loadouts: 0 };
    const items = {};

    games.forEach(game => {
        let countGame = false;
        const gameItemSet = new Set();

        game.players.forEach(player => {
            if (!player) return;

            const valid = category === 'armor'
                ? player.armor != null
                : Array.isArray(player[category]) && player[category].length > 0 && player[category].every(i => i != null);

            if (!valid) return;

            const itemsArray = category === 'armor' ? [player.armor] : player[category];
            const validItems = Array.isArray(itemsArray) ? itemsArray.filter(i => i != null) : itemsArray.filter(i => i);
            if (validItems.length === 0) return;

            countGame = true;
            totals.loadouts++;

            validItems.forEach(item => {
                if (!items[item]) {
                    items[item] = {
                        loadouts: 0,
                        games: 0,
                        levelSum: 0,
                        levelCount: 0,
                        levels: {},
                        isFirstPatch: newItemsSet.has(item)
                    };
                }

                items[item].loadouts++;

                const lvl = Number(player.level);
                if (!isNaN(lvl) && lvl > 0) {
                    items[item].levelSum += lvl;
                    items[item].levelCount++;
                    const lvlRounded = Math.min(300, Math.ceil(lvl / 100) * 100);
                    items[item].levels[lvlRounded] = (items[item].levels[lvlRounded] || 0) + 1;
                }

                gameItemSet.add(item);
            });
        });

        gameItemSet.forEach(item => {
            items[item].games++;
        });

        if (countGame) totals.games++;
    });

    Object.values(items).forEach(itemData => {
        itemData.lvl_avg = itemData.levelCount > 0
            ? Math.round(itemData.levelSum / itemData.levelCount)
            : null;
    });

    return { totals, items };
}

function computeFactionTotals(mongoData) {

    const dataSegmented = factions.map(f => mongoData.filter(game => game.faction === f));
    return factions.reduce((acc, f, i) => {
        acc[f] = parseTotals(dataSegmented[i]);
        return acc;
    }, {});
}
const hasValidArrayLoadout = (arr) =>
    Array.isArray(arr) && arr.length > 0 && arr.every(i => i != null)

const incrementItem = (dataItem, difficulty, mission, key = 'loadouts') => {
    dataItem.total[key]++;
    dataItem.diffs[difficulty] && dataItem.diffs[difficulty][key]++;
    dataItem.missions[mission] && dataItem.missions[mission][key]++;
}

function parseTotals(games) {
    const data = getTotalsDict();

    games.forEach(game => {
        const difficulty = game.difficulty > 6 ? game.difficulty : 7;
        const missionLen = getMissionLength(game.mission);

        categories.forEach(category => {
            let countGame = false; // track if this game counts for this category

            game.players.forEach(player => {
                if (!player) return;

                const valid = category === 'armor'
                    ? player.armor != null
                    : Array.isArray(player[category]) && player[category].length > 0 && player[category].every(i => i != null);

                if (!valid) return;

                countGame = true;

                // increment total valid players (denominator for percentages)
                data.total[category].loadouts++;
                data.total[category].diffs[difficulty].loadouts++;
                data.total[category].missions[missionLen].loadouts++;

                if (category === 'armor') {
                    const dataItem = data[category][player.armor];
                    incrementItem(dataItem, difficulty, missionLen);
                    if (player.level) incrementLevel(dataItem, player.level);
                } else {
                    player[category].forEach(item => {
                        const dataItem = data[category][item];
                        incrementItem(dataItem, difficulty, missionLen);
                        incrementCompanions(dataItem, player, item);
                        if (player.level) incrementLevel(dataItem, player.level);
                    });
                }
            });

            // count unique games where at least one valid player had a valid item
            if (countGame) {
                data.total[category].games++;
                data.total[category].diffs[difficulty].games++;
                data.total[category].missions[missionLen].games++;

                // now track per-item games (unique game counts)
                const allItems = game.players
                    .filter(p => p)
                    .map(p => (category === 'armor' ? [p.armor] : p[category]))
                    .flat()
                    .filter(item => item != null);

                const uniqueItems = [...new Set(allItems)];
                uniqueItems.forEach(item => {
                    const dataItem = data[category][item];
                    incrementItem(dataItem, difficulty, missionLen, 'games');
                });
            }
        });
    });

    categories.forEach(key => {
        sortByLoadouts(data, key);
        generateValues(data, key);
    });

    return data;
}
const getMissionsByLength = (type) => {
    return type === "All"
        ? missionNames[0].concat(missionNames[1])
        : type === "Long" ? missionNames[0] : missionNames[1];
};

const getMissionLength = (missionName) => {
    const longMissions = getMissionsByLength("Long");
    return longMissions.includes(missionName) ? "long" : "short";
};


const sortByLoadouts = (data, key) => {
    const items = data[key];
    const sorted = Object.entries(items)
        .sort(([, a], [, b]) => b.total.loadouts - a.total.loadouts);
    data[key] = Object.fromEntries(sorted);
}

const incrementLevel = (dataItem, level) => {
    dataItem.totallvl.count++;
    dataItem.totallvl.acc = Number(dataItem.totallvl.acc) + Number(level);
    const lvlRounded = Math.min(300, Math.ceil(level / 100) * 100);
    if (dataItem.levels[lvlRounded]) {
        dataItem.levels[lvlRounded]++;
    } else {
        dataItem.levels[lvlRounded] = 1;
    }
}

const incrementCompanions = (dataItem, player, item) => {
    player?.strategem?.forEach((strategem) => {
        if (strategem !== item) {
            if (dataItem.companions.strategem[strategem]) {
                dataItem.companions.strategem[strategem]++;
            } else {
                dataItem.companions.strategem[strategem] = 1;
            }
        }
    })

    player?.weapons?.forEach((weapon) => {
        if (weapon !== item) {
            if (dataItem.companions.weapons[weapon]) {
                dataItem.companions.weapons[weapon]++;
            } else {
                dataItem.companions.weapons[weapon] = 1;
            }
        }
    })
}

const generateValues = (data, key) => {
    const items = data[key];
    let index = 1;
    for (const value in items) {
        const item = items[value];

        const rank_category = key !== 'armor' ? getItemRank(value, getItemsByCategory(items, itemsDict[value].category)) : -1;

        let values = {
            loadouts: -1,
            games: -1,
            avgLevel: -1,
            rank: -1,
            rank_category: -1
        }
        if (item.total.loadouts > 0) {
            values = {
                loadouts_total: item.total.loadouts,
                loadouts: getPercentage(item.total.loadouts, data.total[key].loadouts),
                games: getPercentage(item.total.games, data.total[key].games),
                avgLevel: Number((item.totallvl.acc / item.totallvl.count).toFixed(0)),
                rank: index,
                rank_category
            };
        }
        item.values = values;
        index++;

        const companions = item?.companions;
        if (companions) {
            item.companions.strategem = strategemCompanionsByCategory(companions.strategem);
            item.companions.weapons = weaponCompanionsByCategory(companions.weapons);
        }
    }
}

const getItemRank = (key, data) => {
    const rankIndex = Object.entries(data).findIndex(item => item[0] === key);
    return rankIndex + 1;
}

const getItemsByCategory = (data, category) => {
    const filtered = Object.fromEntries(Object.entries(data).filter(([key, value]) =>
        itemsDict[key].category === category
    ));
    return filtered;
}

const getItemsRanks = (dict, categories) => {
    const ranks = { all: Object.keys(dict).length };

    for (const category of categories) {
        ranks[category] = Object.keys(getItemsByCategory(dict, category)).length;
    }

    return ranks;
}

async function getItemDetails({ id, patch_id, model, dict, categories }) {
    const patchesData = await model.find({
        'filter.difficulty': 0,
        'filter.mission': "All",
    });

    const patchData = patchesData[patch_id];
    const historicalData = getHistoricalData(patchesData, Object.keys(dict));
    const itemPatchData = extractKeyFromFactions(patchData, id);
    const itemHistory = extractKeyFromFactions(historicalData, id);

    const ranks = { all: Object.keys(dict).length };
    for (const category of categories) {
        ranks[category] = Object.keys(getItemsByCategory(dict, category)).length;
    }

    const result = mergeItemData(itemPatchData, itemHistory, ranks);
    parseDiffsValues(result, patchData);
    parseMissionValues(result, patchData);

    return result;
}


module.exports = {
    parseMissionValues,
    mergeItemData,
    extractKeyFromFactions,
    getPercentage,
    getTotalsDict,
    getHistoryDict,
    getItemsByCategory,
    getItemRank,
    weaponCompanionsByCategory,
    generateValues,
    incrementCompanions,
    incrementLevel,
    sortByLoadouts,
    incrementItem,
    getHistoricalData,
    parseDiffsValues,
    saveCategoryData,
    computeFactionTotals,
    buildFilter,
    getMissionsByLength,
    getItemDetails,
    getDistributions,
    parseMMDDYYYY,
    computeFactionTotals2,
    parseTotals2,
    getItemsRanks
};