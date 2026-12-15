import { describe, expect, it } from "vitest"

import {
  parseAddressLocality,
  parseTrailingHouseNumber,
  pointToRingDistanceM,
  selectConfirmedHouseParcel,
} from "../index.js"

const EMPTY_GARDEN_RING: [number, number][] = [
  [461500, 100500],
  [461510, 100500],
  [461510, 100520],
  [461500, 100520],
  [461500, 100500],
]

const BUILDING_PARCEL_RING: [number, number][] = [
  [461510, 100500],
  [461530, 100500],
  [461530, 100520],
  [461510, 100520],
  [461510, 100500],
]

describe("deterministic GURS address-resolution helpers", () => {
  it("parses street, house number, postal code, and locality with or without comma", () => {
    expect(
      parseTrailingHouseNumber("Cankarjeva ulica 12, 1000 Ljubljana")
    ).toEqual({
      streetPart: "Cankarjeva ulica",
      houseNumber: "12",
      cityPart: "1000 Ljubljana",
    })
    expect(
      parseTrailingHouseNumber("Cankarjeva ulica 12 1000 Ljubljana")
    ).toEqual({
      streetPart: "Cankarjeva ulica",
      houseNumber: "12",
      cityPart: "1000 Ljubljana",
    })
    expect(parseAddressLocality("1000 Ljubljana")).toEqual({
      postalCode: "1000",
      locality: "Ljubljana",
    })
    expect(parseAddressLocality("2000")).toEqual({
      postalCode: "2000",
      locality: null,
    })
  })

  it("computes 0 distance inside ring and exact edge distance outside", () => {
    expect(pointToRingDistanceM(461505, 100510, EMPTY_GARDEN_RING)).toBe(0)
    expect(pointToRingDistanceM(461505, 100510, BUILDING_PARCEL_RING)).toBe(5)
  })

  it("matches a building parcel within <= 8 m ONLY when house number explicitly matches", () => {
    const result = selectConfirmedHouseParcel(
      461505,
      100510,
      [
        {
          id: "garden",
          ringD96: EMPTY_GARDEN_RING,
          hasBuilding: false,
          matchesHouseNumber: false,
        },
        {
          id: "house",
          ringD96: BUILDING_PARCEL_RING,
          hasBuilding: true,
          matchesHouseNumber: true,
        },
      ],
      8
    )

    expect(result.candidate?.id).toBe("house")
    expect(result.addressMatchPrecision).toBe("exact_rpe")
  })

  it("never snaps to a neighboring building parcel when house number is unconfirmed", () => {
    const result = selectConfirmedHouseParcel(
      461505,
      100510,
      [
        {
          id: "garden",
          ringD96: EMPTY_GARDEN_RING,
          hasBuilding: false,
          matchesHouseNumber: false,
        },
        {
          id: "neighbor-house",
          ringD96: BUILDING_PARCEL_RING,
          hasBuilding: true,
          matchesHouseNumber: false,
        },
      ],
      8
    )

    expect(result.candidate).toBeNull()
    expect(result.addressMatchPrecision).toBe("approximate_area")
  })

  it("allows direct building parcel hit with building_snap precision", () => {
    const result = selectConfirmedHouseParcel(
      461520,
      100510,
      [
        {
          id: "garden",
          ringD96: EMPTY_GARDEN_RING,
          hasBuilding: false,
          matchesHouseNumber: false,
        },
        {
          id: "house",
          ringD96: BUILDING_PARCEL_RING,
          hasBuilding: true,
          matchesHouseNumber: false,
        },
      ],
      8
    )

    expect(result.candidate?.id).toBe("house")
    expect(result.addressMatchPrecision).toBe("building_snap")
  })
})
