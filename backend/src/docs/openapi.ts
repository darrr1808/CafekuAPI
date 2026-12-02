export const openApiSpec = {
  "openapi": "3.1.0",
  "info": {
    "title": "Jakarta Coffee Atlas API",
    "version": "1.0.0",
    "description": "Read-only REST API serving structured Jakarta coffee shop data from a static JSON dataset (WorldCafeMap). Deployed on Vercel with Node.js and Express.\n"
  },
  "servers": [
    {
      "url": "https://jakarta-coffee-atlas-api.vercel.app/api/v1",
      "description": "Production (Vercel)"
    },
    {
      "url": "http://localhost:3000/api/v1",
      "description": "Local development"
    }
  ],
  "tags": [
    {
      "name": "System",
      "description": "Liveness and dataset provenance endpoints"
    },
    {
      "name": "Shops",
      "description": "Discovery, search, filtering, geographic queries, details, and relationships"
    },
    {
      "name": "Insights",
      "description": "Precomputed dataset statistics and distributions"
    }
  ],
  "paths": {
    "/health": {
      "get": {
        "tags": [
          "System"
        ],
        "summary": "API liveness check",
        "description": "Checks whether the API is running without loading the static dataset.",
        "operationId": "getHealth",
        "responses": {
          "200": {
            "description": "Service is healthy",
            "headers": {
              "Cache-Control": {
                "schema": {
                  "type": "string",
                  "example": "no-store"
                }
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "required": [
                    "data"
                  ],
                  "properties": {
                    "data": {
                      "type": "object",
                      "required": [
                        "status"
                      ],
                      "properties": {
                        "status": {
                          "type": "string",
                          "enum": [
                            "ok"
                          ]
                        }
                      }
                    }
                  }
                },
                "example": {
                  "data": {
                    "status": "ok"
                  }
                }
              }
            }
          }
        }
      }
    },
    "/meta": {
      "get": {
        "tags": [
          "System"
        ],
        "summary": "Get dataset metadata",
        "description": "Returns live computed record counts, source provider, and latest extraction timestamp.",
        "operationId": "getMeta",
        "responses": {
          "200": {
            "description": "Dataset metadata",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "required": [
                    "data"
                  ],
                  "properties": {
                    "data": {
                      "$ref": "#/components/schemas/DatasetMeta"
                    }
                  }
                },
                "example": {
                  "data": {
                    "dataset_name": "Jakarta Coffee Shops",
                    "source": "WorldCafeMap",
                    "total_records": 194,
                    "eligible_records": 176,
                    "last_extracted_at": "2026-11-23T02:44:23+07:00",
                    "dataset_version": "1.0.0"
                  }
                }
              }
            }
          },
          "503": {
            "$ref": "#/components/responses/DatasetUnavailable"
          }
        }
      }
    },
    "/shops": {
      "get": {
        "tags": [
          "Shops"
        ],
        "summary": "List, search, filter, and geo-query eligible coffee shops",
        "description": "Returns a paginated lightweight projection of publicly eligible coffee shops. All supplied filter parameters combine with AND semantics. Missing rating and review_count values always sort last regardless of sort direction.\n",
        "operationId": "listShops",
        "parameters": [
          {
            "name": "q",
            "in": "query",
            "description": "Case-insensitive multi-token search across venue name, location, coffee profile, and amenities (max 200 chars).",
            "schema": {
              "type": "string",
              "maxLength": 200
            }
          },
          {
            "name": "venue_type",
            "in": "query",
            "description": "Filter by venue type (label or snake_case slug, e.g. \"Coffee Shops\" or \"coffee_shops\").",
            "schema": {
              "type": "string"
            }
          },
          {
            "name": "specialty_coffee",
            "in": "query",
            "description": "Filter by specialty coffee classification.",
            "schema": {
              "type": "boolean"
            }
          },
          {
            "name": "district",
            "in": "query",
            "description": "Filter by district (matches both \"Kecamatan Menteng\" and \"Menteng\").",
            "schema": {
              "type": "string"
            }
          },
          {
            "name": "neighborhood",
            "in": "query",
            "description": "Filter by neighborhood (case-insensitive exact match).",
            "schema": {
              "type": "string"
            }
          },
          {
            "name": "category",
            "in": "query",
            "description": "Filter by category entry in identity.categories.",
            "schema": {
              "type": "string"
            }
          },
          {
            "name": "amenities",
            "in": "query",
            "description": "Comma-separated AND amenity filter accepting labels (\"Free Wi-Fi\") or feature slugs (\"wifi,laptop_friendly\").",
            "schema": {
              "type": "string"
            }
          },
          {
            "name": "min_rating",
            "in": "query",
            "description": "Minimum average rating (0 to 5). Excludes unrated venues.",
            "schema": {
              "type": "number",
              "minimum": 0,
              "maximum": 5
            }
          },
          {
            "name": "min_reviews",
            "in": "query",
            "description": "Minimum review count (>= 0). Excludes venues without review counts.",
            "schema": {
              "type": "integer",
              "minimum": 0
            }
          },
          {
            "name": "has_rating",
            "in": "query",
            "description": "Filter to only rated (true) or unrated (false) venues.",
            "schema": {
              "type": "boolean"
            }
          },
          {
            "name": "has_coordinates",
            "in": "query",
            "description": "Filter to venues with valid coordinates (true) or without (false).",
            "schema": {
              "type": "boolean"
            }
          },
          {
            "name": "north",
            "in": "query",
            "description": "Bounding box northern latitude (-90..90). Requires south, east, and west.",
            "schema": {
              "type": "number",
              "minimum": -90,
              "maximum": 90
            }
          },
          {
            "name": "south",
            "in": "query",
            "description": "Bounding box southern latitude (-90..90, <= north). Requires north, east, and west.",
            "schema": {
              "type": "number",
              "minimum": -90,
              "maximum": 90
            }
          },
          {
            "name": "east",
            "in": "query",
            "description": "Bounding box eastern longitude (-180..180). Requires north, south, and west.",
            "schema": {
              "type": "number",
              "minimum": -180,
              "maximum": 180
            }
          },
          {
            "name": "west",
            "in": "query",
            "description": "Bounding box western longitude (-180..180, <= east). Requires north, south, and east.",
            "schema": {
              "type": "number",
              "minimum": -180,
              "maximum": 180
            }
          },
          {
            "name": "lat",
            "in": "query",
            "description": "Origin latitude for Haversine radius search (-90..90). Requires lng and radius_km.",
            "schema": {
              "type": "number",
              "minimum": -90,
              "maximum": 90
            }
          },
          {
            "name": "lng",
            "in": "query",
            "description": "Origin longitude for Haversine radius search (-180..180). Requires lat and radius_km.",
            "schema": {
              "type": "number",
              "minimum": -180,
              "maximum": 180
            }
          },
          {
            "name": "radius_km",
            "in": "query",
            "description": "Search radius in kilometers (> 0 and <= 200). Requires lat and lng.",
            "schema": {
              "type": "number",
              "exclusiveMinimum": 0,
              "maximum": 200
            }
          },
          {
            "name": "sort",
            "in": "query",
            "description": "Sort field. \"distance\" requires lat, lng, and radius_km.",
            "schema": {
              "type": "string",
              "enum": [
                "name",
                "rating",
                "review_count",
                "distance"
              ],
              "default": "name"
            }
          },
          {
            "name": "order",
            "in": "query",
            "description": "Sort direction.",
            "schema": {
              "type": "string",
              "enum": [
                "asc",
                "desc"
              ],
              "default": "asc"
            }
          },
          {
            "name": "page",
            "in": "query",
            "description": "Page number (1-indexed).",
            "schema": {
              "type": "integer",
              "minimum": 1,
              "default": 1
            }
          },
          {
            "name": "limit",
            "in": "query",
            "description": "Items per page (1..100).",
            "schema": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100,
              "default": 20
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Paginated list of coffee shop summaries",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "required": [
                    "data",
                    "pagination"
                  ],
                  "properties": {
                    "data": {
                      "type": "array",
                      "items": {
                        "$ref": "#/components/schemas/ShopSummary"
                      }
                    },
                    "pagination": {
                      "$ref": "#/components/schemas/PaginationMeta"
                    }
                  }
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/BadRequest"
          },
          "503": {
            "$ref": "#/components/responses/DatasetUnavailable"
          }
        }
      }
    },
    "/shops/{id}": {
      "get": {
        "tags": [
          "Shops"
        ],
        "summary": "Get complete public coffee shop profile",
        "description": "Returns the full public venue profile for an eligible coffee shop. Strips internal extraction errors and raw _extras metadata while exposing validated image URLs and resolved similar_venues references.\n",
        "operationId": "getShopById",
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "description": "Canonical coffee shop ID (e.g. jkt-000001).",
            "schema": {
              "type": "string",
              "example": "jkt-000001"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Full public coffee shop detail",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "required": [
                    "data"
                  ],
                  "properties": {
                    "data": {
                      "$ref": "#/components/schemas/PublicVenueDetail"
                    }
                  }
                }
              }
            }
          },
          "404": {
            "$ref": "#/components/responses/VenueNotFound"
          },
          "503": {
            "$ref": "#/components/responses/DatasetUnavailable"
          }
        }
      }
    },
    "/shops/{id}/similar": {
      "get": {
        "tags": [
          "Shops"
        ],
        "summary": "Get resolved similar coffee shops",
        "description": "Returns lightweight summaries of resolved, eligible, deduplicated, non-self similar venues. Unresolved and dangling references are omitted.\n",
        "operationId": "getSimilarShops",
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "description": "Canonical coffee shop ID (e.g. jkt-000001).",
            "schema": {
              "type": "string",
              "example": "jkt-000001"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "List of resolved similar coffee shop summaries",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "required": [
                    "data"
                  ],
                  "properties": {
                    "data": {
                      "type": "array",
                      "items": {
                        "$ref": "#/components/schemas/SimilarVenueSummary"
                      }
                    }
                  }
                }
              }
            }
          },
          "404": {
            "$ref": "#/components/responses/VenueNotFound"
          },
          "503": {
            "$ref": "#/components/responses/DatasetUnavailable"
          }
        }
      }
    },
    "/insights": {
      "get": {
        "tags": [
          "Insights"
        ],
        "summary": "Get aggregated dataset statistics",
        "description": "Returns precomputed venue, geographic, amenity, and rating statistics across all publicly eligible venues. Missing ratings are never treated as zero.\n",
        "operationId": "getInsights",
        "responses": {
          "200": {
            "description": "Aggregated coffee shop insights",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "required": [
                    "data"
                  ],
                  "properties": {
                    "data": {
                      "$ref": "#/components/schemas/DatasetInsights"
                    }
                  }
                }
              }
            }
          },
          "503": {
            "$ref": "#/components/responses/DatasetUnavailable"
          }
        }
      }
    }
  },
  "components": {
    "responses": {
      "BadRequest": {
        "description": "Invalid query, pagination, or coordinate parameter",
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/ApiError"
            },
            "examples": {
              "invalidQuery": {
                "value": {
                  "error": {
                    "code": "INVALID_QUERY",
                    "message": "Parameter 'specialty_coffee' must be 'true' or 'false'."
                  }
                }
              },
              "invalidPagination": {
                "value": {
                  "error": {
                    "code": "INVALID_PAGINATION",
                    "message": "Parameter 'limit' must be an integer between 1 and 100."
                  }
                }
              },
              "invalidCoordinates": {
                "value": {
                  "error": {
                    "code": "INVALID_COORDINATES",
                    "message": "Bounding box parameter 'south' must be less than or equal to 'north'."
                  }
                }
              }
            }
          }
        }
      },
      "VenueNotFound": {
        "description": "Coffee shop does not exist or is not publicly eligible",
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/ApiError"
            },
            "example": {
              "error": {
                "code": "VENUE_NOT_FOUND",
                "message": "The requested coffee shop could not be found."
              }
            }
          }
        }
      },
      "DatasetUnavailable": {
        "description": "Static dataset failed to load or validate",
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/ApiError"
            },
            "example": {
              "error": {
                "code": "DATASET_UNAVAILABLE",
                "message": "The dataset is currently unavailable."
              }
            }
          }
        }
      }
    },
    "schemas": {
      "ApiError": {
        "type": "object",
        "required": [
          "error"
        ],
        "properties": {
          "error": {
            "type": "object",
            "required": [
              "code",
              "message"
            ],
            "properties": {
              "code": {
                "type": "string",
                "enum": [
                  "INVALID_QUERY",
                  "INVALID_PAGINATION",
                  "INVALID_COORDINATES",
                  "ROUTE_NOT_FOUND",
                  "VENUE_NOT_FOUND",
                  "INTERNAL_SERVER_ERROR",
                  "DATASET_UNAVAILABLE"
                ]
              },
              "message": {
                "type": "string"
              }
            }
          }
        }
      },
      "PaginationMeta": {
        "type": "object",
        "required": [
          "page",
          "limit",
          "total",
          "total_pages"
        ],
        "properties": {
          "page": {
            "type": "integer",
            "minimum": 1
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 100
          },
          "total": {
            "type": "integer",
            "minimum": 0
          },
          "total_pages": {
            "type": "integer",
            "minimum": 0
          }
        }
      },
      "DatasetMeta": {
        "type": "object",
        "required": [
          "dataset_name",
          "source",
          "total_records",
          "eligible_records",
          "last_extracted_at",
          "dataset_version"
        ],
        "properties": {
          "dataset_name": {
            "type": "string"
          },
          "source": {
            "type": [
              "string",
              "null"
            ]
          },
          "total_records": {
            "type": "integer"
          },
          "eligible_records": {
            "type": "integer"
          },
          "last_extracted_at": {
            "type": [
              "string",
              "null"
            ],
            "format": "date-time"
          },
          "dataset_version": {
            "type": "string"
          }
        }
      },
      "ShopRatingSummary": {
        "type": "object",
        "required": [
          "average",
          "review_count"
        ],
        "properties": {
          "average": {
            "type": [
              "number",
              "null"
            ]
          },
          "review_count": {
            "type": [
              "integer",
              "null"
            ]
          }
        }
      },
      "ShopSummary": {
        "type": "object",
        "required": [
          "id",
          "name",
          "venue_type",
          "specialty_coffee",
          "district",
          "neighborhood",
          "rating",
          "amenities",
          "location",
          "image_url"
        ],
        "properties": {
          "id": {
            "type": "string"
          },
          "name": {
            "type": [
              "string",
              "null"
            ]
          },
          "venue_type": {
            "type": [
              "string",
              "null"
            ]
          },
          "specialty_coffee": {
            "type": [
              "boolean",
              "null"
            ]
          },
          "district": {
            "type": [
              "string",
              "null"
            ]
          },
          "neighborhood": {
            "type": [
              "string",
              "null"
            ]
          },
          "rating": {
            "$ref": "#/components/schemas/ShopRatingSummary"
          },
          "amenities": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "location": {
            "type": "object",
            "required": [
              "latitude",
              "longitude"
            ],
            "properties": {
              "latitude": {
                "type": [
                  "number",
                  "null"
                ]
              },
              "longitude": {
                "type": [
                  "number",
                  "null"
                ]
              }
            }
          },
          "image_url": {
            "type": [
              "string",
              "null"
            ],
            "format": "uri"
          },
          "distance_km": {
            "type": "number",
            "description": "Included when radius search (lat, lng, radius_km) is active."
          }
        }
      },
      "SimilarVenueSummary": {
        "type": "object",
        "required": [
          "id",
          "name",
          "venue_type",
          "specialty_coffee",
          "district",
          "neighborhood",
          "rating",
          "image_url"
        ],
        "properties": {
          "id": {
            "type": "string"
          },
          "name": {
            "type": [
              "string",
              "null"
            ]
          },
          "venue_type": {
            "type": [
              "string",
              "null"
            ]
          },
          "specialty_coffee": {
            "type": [
              "boolean",
              "null"
            ]
          },
          "district": {
            "type": [
              "string",
              "null"
            ]
          },
          "neighborhood": {
            "type": [
              "string",
              "null"
            ]
          },
          "rating": {
            "$ref": "#/components/schemas/ShopRatingSummary"
          },
          "image_url": {
            "type": [
              "string",
              "null"
            ],
            "format": "uri"
          }
        }
      },
      "ResolvedSimilarVenueRef": {
        "type": "object",
        "required": [
          "coffee_shop_id"
        ],
        "properties": {
          "coffee_shop_id": {
            "type": [
              "string",
              "null"
            ]
          },
          "unresolved": {
            "type": "object",
            "properties": {
              "name": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "source_profile_url": {
                "type": [
                  "string",
                  "null"
                ]
              }
            }
          }
        }
      },
      "PublicVenueDetail": {
        "type": "object",
        "required": [
          "id",
          "identity",
          "location",
          "contact",
          "rating",
          "coffee_profile",
          "amenities",
          "opening_hours",
          "customer_insights",
          "geographic_context",
          "classification",
          "source",
          "images"
        ],
        "properties": {
          "id": {
            "type": "string"
          },
          "identity": {
            "type": "object",
            "properties": {
              "name": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "brand_name": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "branch_name": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "venue_type": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "categories": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "specialty_coffee": {
                "type": [
                  "boolean",
                  "null"
                ]
              },
              "chain": {
                "type": [
                  "string",
                  "boolean",
                  "null"
                ]
              },
              "description": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "known_for": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            }
          },
          "location": {
            "type": "object",
            "properties": {
              "country": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "province": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "city": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "district": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "neighborhood": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "discovered_areas": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "address": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "postal_code": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "latitude": {
                "type": [
                  "number",
                  "null"
                ]
              },
              "longitude": {
                "type": [
                  "number",
                  "null"
                ]
              },
              "nearest_landmark": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "landmark_distance_m": {
                "type": [
                  "number",
                  "null"
                ]
              },
              "walking_time_minutes": {
                "type": [
                  "number",
                  "null"
                ]
              }
            }
          },
          "contact": {
            "type": "object",
            "properties": {
              "phone": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "website": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "instagram": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "facebook": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "tiktok": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "youtube": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "whatsapp": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "email": {
                "type": [
                  "string",
                  "null"
                ]
              }
            }
          },
          "rating": {
            "type": "object",
            "properties": {
              "average": {
                "type": [
                  "number",
                  "null"
                ]
              },
              "review_count": {
                "type": [
                  "integer",
                  "null"
                ]
              },
              "distribution": {
                "type": [
                  "object",
                  "null"
                ],
                "additionalProperties": {
                  "type": [
                    "integer",
                    "null"
                  ]
                }
              },
              "distribution_matches_total": {
                "type": [
                  "boolean",
                  "null"
                ]
              },
              "percentile": {
                "type": [
                  "number",
                  "null"
                ]
              },
              "comparison_group_size": {
                "type": [
                  "integer",
                  "null"
                ]
              }
            }
          },
          "coffee_profile": {
            "type": "object",
            "properties": {
              "known_for": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "signature_drinks": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "brewing_methods": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "roasting_information": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "features": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            }
          },
          "amenities": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "opening_hours": {
            "type": "object",
            "additionalProperties": {
              "type": "string"
            }
          },
          "customer_insights": {
            "type": "object",
            "properties": {
              "themes": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "busiest_day": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "busiest_period": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "quietest_day": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "quietest_period": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "popular_times": {
                "type": "object",
                "additionalProperties": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "time": {
                        "type": "object",
                        "properties": {
                          "hour": {
                            "type": "integer",
                            "minimum": 0,
                            "maximum": 23
                          }
                        }
                      },
                      "popular_index": {
                        "type": "number",
                        "minimum": 0,
                        "maximum": 100
                      }
                    }
                  }
                }
              }
            }
          },
          "geographic_context": {
            "type": "object",
            "properties": {
              "nearby_landmarks": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "nearby_specialty_coffee_shops": {
                "type": [
                  "array",
                  "null"
                ],
                "items": {
                  "type": "string"
                }
              },
              "similar_venues": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/ResolvedSimilarVenueRef"
                }
              }
            }
          },
          "classification": {
            "type": "object",
            "properties": {
              "coffee_relevance": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "verification_status": {
                "type": [
                  "string",
                  "null"
                ]
              }
            }
          },
          "source": {
            "type": "object",
            "properties": {
              "provider": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "profile_url": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "extracted_at": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "source_last_updated": {
                "type": [
                  "string",
                  "null"
                ]
              }
            }
          },
          "images": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uri"
            }
          }
        }
      },
      "DatasetInsights": {
        "type": "object",
        "required": [
          "total_venues",
          "specialty_coffee_venues",
          "venue_type_distribution",
          "district_distribution",
          "neighborhood_distribution",
          "amenity_distribution",
          "rating_summary",
          "geographic_summary"
        ],
        "properties": {
          "total_venues": {
            "type": "integer"
          },
          "specialty_coffee_venues": {
            "type": "integer"
          },
          "venue_type_distribution": {
            "type": "object",
            "additionalProperties": {
              "type": "integer"
            }
          },
          "district_distribution": {
            "type": "object",
            "additionalProperties": {
              "type": "integer"
            }
          },
          "neighborhood_distribution": {
            "type": "object",
            "additionalProperties": {
              "type": "integer"
            }
          },
          "amenity_distribution": {
            "type": "object",
            "additionalProperties": {
              "type": "integer"
            }
          },
          "rating_summary": {
            "type": "object",
            "required": [
              "rated_venues",
              "unrated_venues",
              "average_rating",
              "total_reviews",
              "rating_distribution"
            ],
            "properties": {
              "rated_venues": {
                "type": "integer"
              },
              "unrated_venues": {
                "type": "integer"
              },
              "average_rating": {
                "type": [
                  "number",
                  "null"
                ]
              },
              "total_reviews": {
                "type": "integer"
              },
              "rating_distribution": {
                "type": "object",
                "additionalProperties": {
                  "type": "integer"
                }
              }
            }
          },
          "geographic_summary": {
            "type": "object",
            "required": [
              "venues_with_coordinates",
              "venues_without_coordinates"
            ],
            "properties": {
              "venues_with_coordinates": {
                "type": "integer"
              },
              "venues_without_coordinates": {
                "type": "integer"
              }
            }
          }
        }
      }
    }
  }
} as const;
