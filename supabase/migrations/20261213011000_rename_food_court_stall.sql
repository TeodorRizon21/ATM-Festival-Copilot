-- The old "Food Court" stall now stands inside Central Food Court: give it its own (fictional) name.
update pois set name = 'Smash Corner' where id = 'food_court';
